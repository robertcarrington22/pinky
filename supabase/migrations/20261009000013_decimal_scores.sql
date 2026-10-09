-- Scores to one decimal (8.7): you slide to a score, so whole numbers were too coarse.
-- visits, score history and dare completions become numeric(3,1). The leaderboard view
-- depends on visits.score, so it is dropped and rebuilt unchanged; pin_place takes a
-- numeric score and rounds it to one decimal.

drop function public.leaderboard(int, place_category, int);
drop materialized view leaderboard_city;

alter table visits alter column score type numeric(3,1);
alter table score_history alter column score type numeric(3,1);
alter table dares alter column completion_score type numeric(3,1);

create materialized view leaderboard_city as
with city as (select coalesce(avg(score), 7)::numeric c from visits where score is not null),
raters as (
  select v.user_id,
         ((sum(v.score) + 5 * (select c from city)) / (count(*) + 5)) - (select c from city) as bias
  from visits v where v.score is not null and private.rater_eligible(v.user_id)
  group by v.user_id
),
scored as (
  select v.place_id,
         sum(case when v.verified then 1 else 0.5 end * (v.score - r.bias)) as wsum,
         sum(case when v.verified then 1 else 0.5 end) as w,
         count(*) as raters
  from visits v join raters r on r.user_id = v.user_id
  where v.score is not null
  group by v.place_id
)
select s.place_id, p.neighborhood_id, p.category, s.raters,
       (s.wsum + 5 * (select c from city)) / (s.w + 5) as rank_score
from scored s join places p on p.id = s.place_id
where p.merged_into is null and s.raters >= 3;
create unique index leaderboard_city_place_idx on leaderboard_city (place_id);
create index leaderboard_city_hood_idx on leaderboard_city (neighborhood_id, rank_score desc);
revoke all on leaderboard_city from public, anon, authenticated;

create function public.leaderboard(p_neighborhood int default null, p_category place_category default null, p_limit int default 25)
returns table (place_id uuid, rank int, rank_score numeric, raters bigint)
language sql stable security definer set search_path = public, extensions as $$
  select place_id, row_number() over (order by rank_score desc)::int, rank_score, raters
  from leaderboard_city
  where (p_neighborhood is null or neighborhood_id = p_neighborhood)
    and (p_category is null or category = p_category)
    and (p_neighborhood is null or raters >= 3)
    and (p_neighborhood is not null or raters >= 5)
  order by rank_score desc
  limit p_limit;
$$;
revoke execute on function public.leaderboard(int, place_category, int) from public, anon;
grant execute on function public.leaderboard(int, place_category, int) to authenticated;

drop function public.pin_place(text, place_category, double precision, double precision, smallint, text, text, uuid, text, double precision, double precision, text);
create function public.pin_place(
  p_name text, p_category place_category, p_lat double precision, p_lng double precision,
  p_score numeric default null,           -- 0.0-10.0, one decimal; null = "Not yet" (want to go)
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
  p_score := round(p_score, 1);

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
revoke execute on function public.pin_place(text, place_category, double precision, double precision, numeric, text, text, uuid, text, double precision, double precision, text) from public, anon;
grant execute on function public.pin_place(text, place_category, double precision, double precision, numeric, text, text, uuid, text, double precision, double precision, text) to authenticated;
