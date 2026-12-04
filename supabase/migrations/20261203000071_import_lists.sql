-- Import from Beli (Robert, Dec 2, 2026: "would love an 'import from beli' button", "go with on
-- the phone"). The phone reads a screen recording of someone's Beli list (Apple's text
-- recognition, on the device; nothing about the video leaves the phone) and sends only the rows
-- it read: a name, a neighborhood and a score. Two calls:
--   * match_pois finds each row's place in the directory: the closest name near its neighborhood.
--   * import_visits puts the matches on the person's map in one go.
-- An imported place has no visit date: Beli doesn't show when someone went, and 400 places dated
-- today would read as "went somewhere new this week" to friends. So while importing, the visit
-- triggers leave the dates empty, log no activity and complete no dares (a dare's sender would
-- hear "went to the place you sent" for a visit from last year). A place already on the map is
-- left exactly as it is: Pinky's own score wins.

-- 1. The visit triggers know about imports.
create or replace function private.visits_first_visit() returns trigger
language plpgsql set search_path to 'public', 'extensions' as $function$
begin
  if new.status = 'been' and new.first_visited_on is null
     and coalesce(current_setting('pinky.importing', true), '') <> 'on' then
    new.first_visited_on := current_date;
  end if;
  if tg_op = 'UPDATE' and coalesce(current_setting('pinky.undo_check_off', true), '') <> 'on' then
    new.first_visited_on := coalesce(old.first_visited_on, new.first_visited_on);
  end if;
  return new;
end $function$;

create or replace function private.visits_list_dates() returns trigger
language plpgsql set search_path to 'public', 'extensions' as $function$
begin
  if new.status = 'want' and (tg_op = 'INSERT' or old.status is distinct from 'want')
     and coalesce(current_setting('pinky.importing', true), '') <> 'on' then
    new.listed_on := coalesce(new.listed_on, current_date);
  end if;
  if tg_op = 'UPDATE' and old.status = 'want' and new.status = 'been' then
    new.checked_off_on := current_date;
  end if;
  if tg_op = 'UPDATE' then
    new.listed_on := coalesce(old.listed_on, new.listed_on);
    if not (old.status = 'want' and new.status = 'been') and coalesce(current_setting('pinky.undo_check_off', true), '') <> 'on' then
      new.checked_off_on := old.checked_off_on;
    end if;
  end if;
  return new;
end $function$;

create or replace function private.visits_after_write() returns trigger
language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare
  importing boolean := coalesce(current_setting('pinky.importing', true), '') = 'on';
begin
  if new.status = 'been' and new.score is not null
     and (tg_op = 'INSERT' or old.score is distinct from new.score) then
    insert into score_history (user_id, place_id, score) values (new.user_id, new.place_id, new.score);
    if not importing then
      insert into activity (actor_id, kind, place_id, payload)
        values (new.user_id, case when tg_op = 'INSERT' or old.score is null then 'visit' else 'rescore' end,
                new.place_id, jsonb_build_object('score', new.score));
      -- A Just me visit completes no dare: the dare would tell its sender you went.
      if not new.only_me then
        update dares set status = 'completed', completed_at = private.week_of(now()), completion_score = new.score
          where to_user = new.user_id and place_id = new.place_id and status in ('open', 'accepted');
      end if;
    end if;
  end if;
  return new;
end $function$;

-- 2. Find each row's place: rows are [{i, name, lat, lng, radius_m}], up to 100 a call. The best
-- name within the radius wins (trigram similarity on the folded name), then the closest.
-- `similarity` comes back so the phone can ask about the unsure ones.
create or replace function public.match_pois(p_rows jsonb)
returns table (i int, id text, name text, category place_category, kind text, lat double precision,
               lng double precision, address text, place_id uuid, similarity real, distance_m double precision)
language sql stable security definer set search_path = public, extensions as $$
  with q as (
    select (r->>'i')::int as i,
           private.fold(left(r->>'name', 80)) as fname,
           st_setsrid(st_makepoint((r->>'lng')::float8, (r->>'lat')::float8), 4326)::geography as g,
           least(greatest(coalesce((r->>'radius_m')::int, 3000), 200), 30000) as radius
      from (select r from jsonb_array_elements(p_rows) r limit 100) x
     where nullif(trim(r->>'name'), '') is not null and r->>'lat' is not null and r->>'lng' is not null
  )
  select q.i, d.id, d.name, d.category, d.kind, st_y(d.location::geometry), st_x(d.location::geometry),
         d.address, pl.id, d.sim, d.dist
    from q
    cross join lateral (
      select p.id, p.name, p.category, p.kind, p.location, p.address,
             extensions.similarity(p.search_name, q.fname) as sim, st_distance(p.location, q.g) as dist
        from pois p
       where p.search_name operator(extensions.%) q.fname
         and st_dwithin(p.location, q.g, q.radius)
         and not p.closed and p.tier >= 1
       order by extensions.similarity(p.search_name, q.fname) desc, st_distance(p.location, q.g)
       limit 1
    ) d
    left join places pl on pl.poi_id = d.id and pl.merged_into is null;
$$;
revoke execute on function public.match_pois(jsonb) from public;
grant execute on function public.match_pois(jsonb) to anon, authenticated;

-- 3. Put the matches on your map: rows are [{poi_id, score}] (score null = want to go), up to
-- 500 a call. Returns each row's place and whether it was added (false: already on your map).
create or replace function public.import_visits(p_rows jsonb)
returns table (poi text, place uuid, added boolean)
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := auth.uid();
  r jsonb;
  s numeric;
  pid uuid;
  pname text;
  n int;
begin
  if me is null then raise exception 'not signed in'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'import takes up to 500 rows';
  end if;
  perform set_config('pinky.importing', 'on', true);
  for r in select x from jsonb_array_elements(p_rows) x loop
    poi := r->>'poi_id';
    place := null;
    added := false;
    s := round((r->>'score')::numeric, 1);
    if s is not null and (s < 0 or s > 10) then
      return next;
      continue;
    end if;
    select pl.id, pl.name into pid, pname from places pl where pl.poi_id = poi;
    if pid is null then
      insert into places (id, name, category, kind, location, address, poi_id, created_by)
        select gen_random_uuid(), d.name, d.category, d.kind, d.location, d.address, d.id, me
          from pois d where d.id = poi
        returning id, name into pid, pname;
    end if;
    if pid is not null then
      place := pid;
      insert into visits (user_id, place_id, status, score, name_given, visit_count, first_visited_on, verified)
        values (me, pid, case when s is null then 'want' else 'been' end::visit_status, s, pname,
                case when s is null then 0 else 1 end, null, false)
        on conflict (user_id, place_id) do nothing;
      get diagnostics n = row_count;
      added := n > 0;
    end if;
    return next;
  end loop;
  perform set_config('pinky.importing', 'off', true);
end $$;
revoke execute on function public.import_visits(jsonb) from public, anon;
grant execute on function public.import_visits(jsonb) to authenticated;
