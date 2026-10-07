-- A kind under each category, for the icon: a meat market is a shop with a steak, not
-- "food" with a fork and knife. Kinds are defined in app/src/lib/kinds.ts (the app falls
-- back to the category icon for any kind it doesn't know), so this is plain text.

alter table pois add column kind text check (kind ~ '^[a-z]{2,20}$');
alter table places add column kind text check (kind ~ '^[a-z]{2,20}$');

-- "What's here?" ---------------------------------------------------------------
drop function public.nearby_pois(double precision, double precision, int);
create function public.nearby_pois(p_lat double precision, p_lng double precision, radius_m int default 30)
returns table (id text, place_id uuid, name text, category place_category, kind text, lat double precision, lng double precision,
               address text, distance_m double precision)
language plpgsql stable security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare
  here geography := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  -- ~100 ft, or ~260 ft when fewer than three businesses are that close.
  r int := case when (select count(*) from pois d where st_dwithin(d.location, here, radius_m)) >= 3
                then radius_m else 80 end;
begin
  return query
    with known as (
      select p.id::text as id, p.id as place_id, p.name, p.category, p.kind,
             st_y(p.location::geometry) as lat, st_x(p.location::geometry) as lng,
             p.address, st_distance(p.location, here) as distance_m, p.poi_id
      from places p
      where p.merged_into is null and st_dwithin(p.location, here, r)
        and auth.uid() is not null and private.place_visible(auth.uid(), p.id)
    ),
    directory as (
      select d.id, null::uuid, d.name, d.category, d.kind, st_y(d.location::geometry), st_x(d.location::geometry),
             d.address, st_distance(d.location, here)
      from pois d
      where st_dwithin(d.location, here, r)
        and not exists (select 1 from known k where k.poi_id = d.id or lower(k.name) = lower(d.name))
    )
    select x.* from (
      select k.id, k.place_id, k.name, k.category, k.kind, k.lat, k.lng, k.address, k.distance_m from known k
      union all
      select * from directory
    ) x
    order by x.distance_m
    limit 8;
end $$;
revoke execute on function public.nearby_pois(double precision, double precision, int) from public;
grant execute on function public.nearby_pois(double precision, double precision, int) to anon, authenticated;

-- Search ----------------------------------------------------------------------
drop function public.search_pois(text, double precision, double precision, int);
create function public.search_pois(p_q text, p_lat double precision, p_lng double precision, p_limit int default 12)
returns table (id text, name text, category place_category, kind text, lat double precision, lng double precision,
               address text, distance_m double precision)
language sql stable security definer
set search_path = public, extensions
as $$
  with here as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography g),
  q as (select private.fold(trim(p_q)) as t)
  select d.id, d.name, d.category, d.kind, st_y(d.location::geometry), st_x(d.location::geometry), d.address,
         st_distance(d.location, here.g)
  from pois d, here, q
  -- From three letters: shorter queries match too much of the city to be useful or fast.
  -- (The app shows your own places from the first letter.)
  where length(q.t) >= 3 and (d.search_name like '%' || q.t || '%' or q.t <% d.search_name)
  order by
    (d.search_name like q.t || '%') desc,
    (d.search_name like '%' || q.t || '%') desc,
    round((q.t <<-> d.search_name)::numeric, 1),  -- word distance, coarse so nearby wins ties
    st_distance(d.location, here.g)
  limit least(p_limit, 25);
$$;
revoke execute on function public.search_pois(text, double precision, double precision, int) from public;
grant execute on function public.search_pois(text, double precision, double precision, int) to anon, authenticated, service_role;

-- Assistant: places near a point, optionally one category or one kind ("a butcher near me").
drop function public.pois_near(double precision, double precision, place_category, int, int);
create function public.pois_near(p_lat double precision, p_lng double precision, p_category place_category default null,
                                 p_radius_m int default 800, p_limit int default 15, p_kind text default null)
returns table (id text, name text, category place_category, kind text, lat double precision, lng double precision,
               address text, distance_m double precision)
language sql stable security definer set search_path = public, extensions as $$
  with here as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography g)
  select d.id, d.name, d.category, d.kind, st_y(d.location::geometry), st_x(d.location::geometry), d.address,
         st_distance(d.location, here.g)
  from pois d, here
  where st_dwithin(d.location, here.g, least(p_radius_m, 3000))
    and (p_category is null or d.category = p_category)
    and (p_kind is null or d.kind = p_kind)
  order by st_distance(d.location, here.g)
  limit least(p_limit, 30);
$$;
revoke execute on function public.pois_near(double precision, double precision, place_category, int, int, text) from public, anon, authenticated;
grant execute on function public.pois_near(double precision, double precision, place_category, int, int, text) to service_role;

-- Pinning carries the kind: from the directory when picked there, else what the app guessed.
drop function public.pin_place(text, place_category, double precision, double precision, smallint, text, text, uuid, text, double precision, double precision);
create function public.pin_place(
  p_name text, p_category place_category, p_lat double precision, p_lng double precision,
  p_score smallint default null,          -- null = "Not yet" (want to go)
  p_thought text default null,
  p_address text default null,
  p_place_id uuid default null,           -- picked a known place
  p_poi_id text default null,             -- picked a directory POI
  p_device_lat double precision default null, -- only to compute `verified`; never stored
  p_device_lng double precision default null,
  p_kind text default null
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := auth.uid();
  pid uuid := p_place_id;
  pt geography := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  near boolean := p_device_lat is not null
    and st_dwithin(pt, st_setsrid(st_makepoint(p_device_lng, p_device_lat), 4326)::geography, 150);
  k text := case when p_kind ~ '^[a-z]{2,20}$' then p_kind end;
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_score is not null and (p_score < 0 or p_score > 10) then raise exception 'score must be 0-10'; end if;

  if pid is null and p_poi_id is not null then
    select id into pid from places where poi_id = p_poi_id;
    if pid is null then
      insert into places (name, category, kind, location, address, poi_id, created_by)
        select d.name, d.category, d.kind, d.location, coalesce(d.address, p_address), d.id, me from pois d where d.id = p_poi_id
        returning id into pid;
    end if;
  end if;
  if pid is null then
    insert into places (name, category, kind, location, address, created_by)
      values (trim(p_name), p_category, k, pt, p_address, me) returning id into pid;
  end if;

  insert into visits (user_id, place_id, status, score, name_given, visit_count, first_visited_on, verified)
    values (me, pid, case when p_score is null then 'want' else 'been' end::visit_status, p_score, trim(p_name),
            case when p_score is null then 0 else 1 end, case when p_score is null then null else current_date end, near)
  on conflict (user_id, place_id) do update set
    status = excluded.status,
    score = excluded.score,
    name_given = excluded.name_given,
    visit_count = greatest(visits.visit_count, excluded.visit_count),
    first_visited_on = coalesce(visits.first_visited_on, excluded.first_visited_on),
    verified = visits.verified or excluded.verified,
    updated_at = now();

  if nullif(trim(p_thought), '') is not null then
    insert into thoughts (user_id, place_id, body) values (me, pid, trim(p_thought));
  end if;
  return pid;
end $$;
revoke execute on function public.pin_place(text, place_category, double precision, double precision, smallint, text, text, uuid, text, double precision, double precision, text) from public, anon;
grant execute on function public.pin_place(text, place_category, double precision, double precision, smallint, text, text, uuid, text, double precision, double precision, text) to authenticated;
