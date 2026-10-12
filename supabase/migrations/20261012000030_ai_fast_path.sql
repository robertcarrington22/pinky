-- Ask Pinky's fast path (Robert, Oct 12, 2026: "the pinky rec should always be worthwhile and
-- thought out. i care deeply about quality, want cost to be optimized").
--
-- Most asks don't need the web every time: the database already knows what's near, what's on
-- your list, what your friends scored, and what Pinky's community rates. Two pieces:
--
--  * place_facts: what we've verified about a place (weekly hours, price per person, booking,
--    the room, what it's known for), in our own words, with sources and the date we checked.
--    One row per place, shared by every user, so a lookup is paid once and reused until it's
--    due again. No third-party ratings or review text are stored. Service role only.
--  * ai_candidates: the places around a point that someone vouched for (on your list, your own
--    7+, a friend's 7+, Pinky's community with 3+ raters, or researched facts), each with your
--    visit, every friend who went (score, shared note), the community score and the facts. Same
--    rules as everywhere: accepted follows only, never only_me visits, notes only when shared.
--    The fast path picks only from these; unknown places go to the full planner.

create table public.place_facts (
  key text primary key,                     -- 'poi:<directory id>' or 'place:<uuid>'
  name text not null,
  hours jsonb,                              -- {"mon": [["17:00","23:00"]], ...}; a close before open runs past midnight
  hours_note text,                          -- "Kitchen closes at 10", "Closed Mondays"
  price_pp int check (price_pp between 1 and 1000),   -- typical all-in per person (tax and tip), dollars
  booking text check (booking in ('walk_in', 'reserve', 'either')),
  booking_note text,                        -- "Resy, 14 days out at 10am"
  vibe text[] not null default '{}',        -- "candlelit", "counter seats", "loud"
  known_for text check (char_length(known_for) <= 160),  -- our words: "hand-rolled pasta, a 45-minute wait by 7"
  good_for text[] not null default '{}',    -- date, groups, solo, work, late, brunch, kids, outdoor, quiet
  closed boolean not null default false,    -- permanently closed
  sources text[] not null default '{}',
  checked_on date not null default current_date,
  updated_at timestamptz not null default now()
);
alter table public.place_facts enable row level security;
revoke all on public.place_facts from public, anon, authenticated;
grant select, insert, update on public.place_facts to service_role;

-- Facts for a place key (the facts row's key), for the planner and the eval.
create function public.ai_facts_upsert(p_key text, p_name text, p_facts jsonb)
returns void
language sql security definer set search_path = public as $$
  insert into place_facts as f (key, name, hours, hours_note, price_pp, booking, booking_note, vibe, known_for, good_for, closed, sources, checked_on, updated_at)
  values (
    p_key, left(p_name, 120), p_facts->'hours', left(p_facts->>'hours_note', 120),
    nullif(p_facts->>'price_pp', '')::int, nullif(p_facts->>'booking', ''), left(p_facts->>'booking_note', 120),
    coalesce(array(select left(jsonb_array_elements_text(p_facts->'vibe'), 40)), '{}'),
    left(p_facts->>'known_for', 160),
    coalesce(array(select left(jsonb_array_elements_text(p_facts->'good_for'), 20)), '{}'),
    coalesce((p_facts->>'closed')::boolean, false),
    coalesce(array(select left(jsonb_array_elements_text(p_facts->'sources'), 300)), '{}'),
    current_date, now())
  on conflict (key) do update set
    name = excluded.name, hours = excluded.hours, hours_note = excluded.hours_note, price_pp = excluded.price_pp,
    booking = excluded.booking, booking_note = excluded.booking_note, vibe = excluded.vibe, known_for = excluded.known_for,
    good_for = excluded.good_for, closed = excluded.closed, sources = excluded.sources, checked_on = current_date, updated_at = now()
$$;

create function public.ai_candidates(
  p_user uuid, p_lat double precision, p_lng double precision, p_radius_m int default 1500,
  p_category place_category default null, p_kind text default null, p_limit int default 60)
returns table (key text, place_id uuid, poi_id text, name text, category place_category, kind text, neighborhood text,
               lat double precision, lng double precision, distance_m double precision,
               your_status visit_status, your_score numeric, friends jsonb,
               community_score numeric, community_n int, facts jsonb)
language sql stable security definer set search_path = public, extensions as $$
  with origin as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography as g),
  near as (
    select pl.*, st_distance(pl.location, o.g) as d
    from places pl cross join origin o
    where pl.merged_into is null
      and st_dwithin(pl.location, o.g, least(coalesce(p_radius_m, 1500), 8000))
      and (p_category is null or pl.category = p_category)
      and (p_kind is null or pl.kind = p_kind)
  ),
  scored as (
    select n.*,
      yv.status as y_status, yv.score as y_score,
      (select jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.display_name, 'score', v.score,
                                           'note', private.shared_note(v.user_id, n.id)) order by v.score desc)
         from visits v
         join follows f on f.followee_id = v.user_id and f.follower_id = p_user and f.status = 'accepted'
         join profiles pr on pr.id = v.user_id
        where v.place_id = n.id and v.score is not null and not v.only_me) as fr,
      lb.rank_score, lb.raters,
      fa.facts
    from near n
    left join visits yv on yv.place_id = n.id and yv.user_id = p_user
    left join leaderboard_city lb on lb.place_id = n.id and lb.raters >= 3
    left join lateral (
      select to_jsonb(pf) - 'key' - 'updated_at' as facts from place_facts pf
      where pf.key = coalesce('poi:' || n.poi_id, 'place:' || n.id)
    ) fa on true
  ),
  vouched as (
    select * from scored s
    where not coalesce((s.facts->>'closed')::boolean, false)
      and not (s.y_status = 'been' and s.y_score <= 6)
      and (
        s.y_status = 'want'
        or (s.y_status = 'been' and s.y_score >= 7)
        or exists (select 1 from jsonb_array_elements(coalesce(s.fr, '[]')) x where (x->>'score')::numeric >= 7)
        or s.rank_score >= 7
        or s.facts->>'known_for' is not null
      )
  ),
  -- Directory places nobody on Pinky has added yet, but that we've researched.
  researched as (
    select 'poi:' || p.id as key, null::uuid as place_id, p.id as poi_id, p.name, p.category, p.kind,
           (select nb.name from neighborhoods nb where st_intersects(nb.geom, p.location) limit 1) as neighborhood,
           st_y(p.location::geometry) as lat, st_x(p.location::geometry) as lng, st_distance(p.location, o.g) as d,
           to_jsonb(pf) - 'key' - 'updated_at' as facts
    from place_facts pf
    join pois p on 'poi:' || p.id = pf.key
    cross join origin o
    where not pf.closed and pf.known_for is not null
      and st_dwithin(p.location, o.g, least(coalesce(p_radius_m, 1500), 8000))
      and (p_category is null or p.category = p_category)
      and (p_kind is null or p.kind = p_kind)
      and not exists (select 1 from places pl where pl.poi_id = p.id and pl.merged_into is null)
  )
  select * from (
    select coalesce('poi:' || v.poi_id, 'place:' || v.id) as key, v.id as place_id, v.poi_id, v.name, v.category, v.kind,
           (select nb.name from neighborhoods nb where nb.id = v.neighborhood_id) as neighborhood,
           st_y(v.location::geometry) as lat, st_x(v.location::geometry) as lng, v.d as distance_m,
           v.y_status as your_status, v.y_score as your_score, coalesce(v.fr, '[]'::jsonb) as friends,
           round(v.rank_score, 1) as community_score, v.raters::int as community_n, v.facts
    from vouched v
    union all
    select r.key, r.place_id, r.poi_id, r.name, r.category, r.kind, r.neighborhood, r.lat, r.lng, r.d,
           null::visit_status, null::numeric, '[]'::jsonb, null::numeric, null::int, r.facts
    from researched r
  ) c
  order by c.distance_m
  limit least(coalesce(p_limit, 60), 120)
$$;

revoke execute on function public.ai_facts_upsert(text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.ai_candidates(uuid, double precision, double precision, int, place_category, text, int) from public, anon, authenticated;
grant execute on function public.ai_facts_upsert(text, text, jsonb) to service_role;
grant execute on function public.ai_candidates(uuid, double precision, double precision, int, place_category, text, int) to service_role;
