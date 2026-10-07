-- Triggers and RPCs. Every RPC is one round trip and has a pgTAP test in supabase/tests.

-- Neighborhood by point-in-polygon at write time.
create function places_set_neighborhood() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  new.neighborhood_id := (select id from neighborhoods n where st_covers(n.geom, new.location) limit 1);
  return new;
end $$;
create trigger places_set_neighborhood before insert or update of location on places
  for each row execute function places_set_neighborhood();

-- Visit writes: append score history, log activity (week granularity), complete matching dares.
create function visits_after_write() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.status = 'been' and (tg_op = 'INSERT' or old.score is distinct from new.score) then
    insert into score_history (user_id, place_id, score) values (new.user_id, new.place_id, new.score);
    insert into activity (actor_id, kind, place_id, payload)
      values (new.user_id, case when tg_op = 'INSERT' or old.status = 'want' then 'visit' else 'rescore' end,
              new.place_id, jsonb_build_object('score', new.score));
    update dares set status = 'completed', completed_at = now(), completion_score = new.score
      where to_user = new.user_id and place_id = new.place_id and status in ('open', 'accepted');
  end if;
  return new;
end $$;
create trigger visits_after_write after insert or update on visits
  for each row execute function visits_after_write();

-- "What's here?": known places first, then the POI directory, nearest first.
create function nearby_pois(p_lat double precision, p_lng double precision, radius_m int default 120)
returns table (id text, place_id uuid, name text, category place_category, lat double precision, lng double precision,
               address text, distance_m double precision)
language sql stable security invoker set search_path = public, extensions as $$
  with here as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography g),
  known as (
    select p.id::text, p.id as place_id, p.name, p.category, st_y(p.location::geometry) as lat, st_x(p.location::geometry) as lng,
           p.address, st_distance(p.location, here.g) as distance_m, p.poi_id
    from places p, here
    where p.merged_into is null and st_dwithin(p.location, here.g, radius_m)
  ),
  directory as (
    select d.id, null::uuid, d.name, d.category, st_y(d.location::geometry), st_x(d.location::geometry),
           d.address, st_distance(d.location, here.g)
    from pois d, here
    where st_dwithin(d.location, here.g, radius_m)
      and not exists (select 1 from known k where k.poi_id = d.id or lower(k.name) = lower(d.name))
  )
  select * from (
    select id, place_id, name, category, lat, lng, address, distance_m from known
    union all
    select * from directory
  ) x
  order by distance_m
  limit 6;
$$;

-- The most important action in the app. Links to a known place / POI, or creates one at
-- the exact pressed coordinate, then upserts your visit and optional thought.
create function pin_place(
  p_name text, p_category place_category, p_lat double precision, p_lng double precision,
  p_score smallint default null,          -- null = "Not yet" (want to go)
  p_thought text default null,
  p_address text default null,
  p_place_id uuid default null,           -- picked a known place
  p_poi_id text default null,             -- picked a directory POI
  p_device_lat double precision default null, -- only to compute `verified`; never stored
  p_device_lng double precision default null
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := auth.uid();
  pid uuid := p_place_id;
  pt geography := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  near boolean := p_device_lat is not null
    and st_dwithin(pt, st_setsrid(st_makepoint(p_device_lng, p_device_lat), 4326)::geography, 150);
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_score is not null and (p_score < 0 or p_score > 10) then raise exception 'score must be 0-10'; end if;

  if pid is null and p_poi_id is not null then
    select id into pid from places where poi_id = p_poi_id;
    if pid is null then
      insert into places (name, category, location, address, poi_id, created_by)
        select d.name, d.category, d.location, coalesce(d.address, p_address), d.id, me from pois d where d.id = p_poi_id
        returning id into pid;
    end if;
  end if;
  if pid is null then
    insert into places (name, category, location, address, created_by)
      values (trim(p_name), p_category, pt, p_address, me) returning id into pid;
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

-- Places in common + taste match. Mirrors app/src/lib/taste.ts (keep the constants in sync).
create function overlap(other uuid)
returns table (in_common int, taste_match int)
language plpgsql stable security invoker set search_path = public, extensions as $$
declare
  city_mean constant numeric := 7;
  mean_shrink constant numeric := 2;
  diff_scale constant numeric := 4;
  match_shrink constant numeric := 3;
  ma numeric; mb numeric; n int; d numeric;
begin
  if not can_see(auth.uid(), other) then raise exception 'not visible'; end if;
  select (coalesce(sum(score), 0) + mean_shrink * city_mean) / (count(score) + mean_shrink) into ma
    from visits where user_id = auth.uid() and status = 'been';
  select (coalesce(sum(score), 0) + mean_shrink * city_mean) / (count(score) + mean_shrink) into mb
    from visits where user_id = other and status = 'been' and not only_me;
  select count(*), coalesce(avg(abs((a.score - ma) - (b.score - mb))), 0) into n, d
    from visits a join visits b on a.place_id = b.place_id
    where a.user_id = auth.uid() and b.user_id = other and a.status = 'been' and b.status = 'been' and not b.only_me;
  in_common := n;
  taste_match := case when n < 3 then null
    else round(100 * (0.5 + (greatest(0, least(1, 1 - d / diff_scale)) - 0.5) * n / (n + match_shrink))) end;
  return next;
end $$;

-- Leaderboard. Eligibility and weights live here so they can be tuned without a release.
create function rater_eligible(uid uuid) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select p.created_at < now() - interval '7 days'
     and (select count(*) from visits v where v.user_id = uid and v.status = 'been') >= 5
     and (select count(distinct pl.neighborhood_id) from visits v join places pl on pl.id = v.place_id
          where v.user_id = uid and v.status = 'been') >= 2
  from profiles p where p.id = uid;
$$;

create materialized view leaderboard_city as
with city as (select coalesce(avg(score), 7)::numeric c from visits where status = 'been'),
raters as (
  select v.user_id,
         ((sum(v.score) + 5 * (select c from city)) / (count(*) + 5)) - (select c from city) as bias
  from visits v where v.status = 'been' and rater_eligible(v.user_id)
  group by v.user_id
),
scored as (
  select v.place_id,
         sum(case when v.verified then 1 else 0.5 end * (v.score - r.bias)) as wsum,
         sum(case when v.verified then 1 else 0.5 end) as w,
         count(*) as raters
  from visits v join raters r on r.user_id = v.user_id
  where v.status = 'been'
  group by v.place_id
)
select s.place_id, p.neighborhood_id, p.category, s.raters,
       (s.wsum + 5 * (select c from city)) / (s.w + 5) as rank_score
from scored s join places p on p.id = s.place_id
where p.merged_into is null and s.raters >= 3;

create unique index leaderboard_city_place_idx on leaderboard_city (place_id);
create index leaderboard_city_hood_idx on leaderboard_city (neighborhood_id, rank_score desc);

create function leaderboard(p_neighborhood int default null, p_category place_category default null, p_limit int default 25)
returns table (place_id uuid, rank int, rank_score numeric, raters bigint)
language sql stable security invoker set search_path = public, extensions as $$
  select place_id, row_number() over (order by rank_score desc)::int, rank_score, raters
  from leaderboard_city
  where (p_neighborhood is null or neighborhood_id = p_neighborhood)
    and (p_category is null or category = p_category)
    and (p_neighborhood is null or raters >= 3)
    and (p_neighborhood is not null or raters >= 5)
  order by rank_score desc
  limit p_limit;
$$;

revoke all on leaderboard_city from anon, authenticated;
grant select on leaderboard_city to authenticated; -- aggregates only, no user ids

select cron.schedule('refresh-leaderboard', '*/10 * * * *', 'refresh materialized view concurrently leaderboard_city');
