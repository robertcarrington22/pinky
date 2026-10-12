-- Ask Pinky as a planner, not a chat bot (Robert, Oct 12, 2026: "think AI specific to taste
-- and other things... be smart, go outside of my scope when needed").
--
--  * Memory: the few things you told Pinky about yourself that should hold next time
--    ("vegetarian", "hates long waits", "usually $40 a person"). Never places, times or
--    where you were. You can see every line and forget any of them (my_ai_memory,
--    forget_ai_memory); the assistant reads and adds (service role only).
--  * ai_friend_map: one friend's map, for "Saturday with Mo" and "where would Mo take me":
--    their best and worst places, shared notes, and your own visit on each. Accepted follows
--    only, never only_me visits, notes only when shared (same rules as ai_friend_places).
--  * ai_edges: neighborhoods next to the ones you know that you haven't been to yet, with a
--    friend's best place there. The same idea as Home's "edges of your map" (lib/home.ts).

create table private.ai_memory (
  user_id uuid primary key references auth.users (id) on delete cascade,
  facts jsonb not null default '[]'::jsonb,   -- [{ "t": "vegetarian", "on": "2026-10-12" }], newest last
  updated_at timestamptz not null default now()
);
alter table private.ai_memory enable row level security;

-- Keep MEMORY_MAX in sync with the assistant function (supabase/functions/assistant/planner.ts).
create function public.ai_memory_get(p_user uuid)
returns text[]
language sql stable security definer set search_path = public, private as $$
  select coalesce(array(select f->>'t' from private.ai_memory m, jsonb_array_elements(m.facts) f where m.user_id = p_user), '{}')
$$;

-- Adds new lines (trimmed, 80 chars max, case-insensitive duplicates skipped); keeps the newest 12.
create function public.ai_memory_add(p_user uuid, p_facts text[])
returns text[]
language plpgsql security definer set search_path = public, private as $$
declare
  kept jsonb;
  added text[] := '{}';
  f text;
begin
  insert into private.ai_memory (user_id) values (p_user) on conflict (user_id) do nothing;
  select facts into kept from private.ai_memory where user_id = p_user for update;
  foreach f in array coalesce(p_facts, '{}') loop
    f := left(btrim(f), 80);
    continue when f = '' or exists (select 1 from jsonb_array_elements(kept) x where lower(x->>'t') = lower(f));
    kept := kept || jsonb_build_array(jsonb_build_object('t', f, 'on', current_date));
    added := added || f;
  end loop;
  if jsonb_array_length(kept) > 12 then
    kept := (select jsonb_agg(e.x order by e.i) from jsonb_array_elements(kept) with ordinality e(x, i)
                where i > jsonb_array_length(kept) - 12);
  end if;
  update private.ai_memory set facts = kept, updated_at = now() where user_id = p_user;
  return added;
end $$;

-- What Pinky remembers about you, for the app.
create function public.my_ai_memory()
returns table (fact text, added date)
language sql stable security definer set search_path = public, private as $$
  select f->>'t', (f->>'on')::date
  from private.ai_memory m, jsonb_array_elements(m.facts) f
  where m.user_id = auth.uid()
$$;

-- Forget one line, or everything (null).
create function public.forget_ai_memory(p_fact text default null)
returns void
language sql security definer set search_path = public, private as $$
  update private.ai_memory
     set facts = case when p_fact is null then '[]'::jsonb
                      else coalesce((select jsonb_agg(x) from jsonb_array_elements(facts) x where lower(x->>'t') <> lower(p_fact)), '[]'::jsonb) end,
         updated_at = now()
   where user_id = auth.uid()
$$;

-- One friend's map, by first name, full name or handle. At most two friends match.
create function public.ai_friend_map(p_user uuid, p_friend text)
returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  with who as (
    select p.id, p.display_name, p.handle
    from follows f join profiles p on p.id = f.followee_id
    where f.follower_id = p_user and f.status = 'accepted'
      and (lower(p.display_name) = lower(btrim(p_friend))
           or lower(p.handle) = lower(ltrim(btrim(p_friend), '@'))
           or lower(p.display_name) like lower(btrim(p_friend)) || ' %')
    limit 2
  ),
  theirs as (
    select w.id as friend, pl.id, pl.name, pl.category, pl.kind, n.name as hood,
           st_y(pl.location::geometry) as lat, st_x(pl.location::geometry) as lng,
           v.score, private.shared_note(w.id, pl.id) as note, yv.status as your_status, yv.score as your_score,
           row_number() over (partition by w.id order by v.score desc, v.updated_at desc) as top_rank,
           row_number() over (partition by w.id order by v.score asc, v.updated_at desc) as low_rank
    from who w
    join visits v on v.user_id = w.id and v.score is not null and not v.only_me
    join places pl on pl.id = v.place_id and pl.merged_into is null
    left join neighborhoods n on n.id = pl.neighborhood_id
    left join visits yv on yv.place_id = pl.id and yv.user_id = p_user
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', w.id, 'name', w.display_name, 'handle', w.handle,
    'taste_match', t.taste_match, 'in_common', t.in_common,
    'places', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'name', x.name, 'category', x.category, 'kind', x.kind, 'neighborhood', x.hood,
               'lat', x.lat, 'lng', x.lng, 'score', x.score, 'note', x.note,
               'your_status', x.your_status, 'your_score', x.your_score)
             order by x.score desc)
      from theirs x where x.friend = w.id and (x.top_rank <= 25 or (x.low_rank <= 5 and x.score <= 6))), '[]'::jsonb)
  )), '[]'::jsonb)
  from who w cross join lateral private.taste(p_user, w.id) t
$$;

-- Neighborhoods at the edges of your map: within ~1.8 km of one you've been to, none of
-- your own places in them yet. Those with a friend's 8+ come first.
create function public.ai_edges(p_user uuid, p_limit int default 6)
returns table (neighborhood text, borough text, next_to text, lat double precision, lng double precision,
               distance_m double precision, friend text, friend_place text, friend_score numeric)
language sql stable security definer set search_path = public, extensions as $$
  with hood as (
    select id, name, borough, st_centroid(geom::geometry)::geography as c from neighborhoods
  ),
  known as (
    select distinct pl.neighborhood_id as id
    from visits v join places pl on pl.id = v.place_id
    where v.user_id = p_user and v.status = 'been' and pl.neighborhood_id is not null
  ),
  edge as (
    select distinct on (h.id) h.id, h.name, h.borough, h.c, k2.name as next_to, st_distance(h.c, k2.c) as d
    from hood h
    join known k on true
    join hood k2 on k2.id = k.id
    where h.id not in (select id from known) and st_dwithin(h.c, k2.c, 1800)
    order by h.id, st_distance(h.c, k2.c)
  )
  select e.name, e.borough, e.next_to, st_y(e.c::geometry), st_x(e.c::geometry), e.d,
         best.friend, best.place, best.score
  from edge e
  left join lateral (
    select pr.display_name as friend, pl.name as place, v.score
    from places pl
    join visits v on v.place_id = pl.id and v.score >= 8 and not v.only_me
    join follows f on f.followee_id = v.user_id and f.follower_id = p_user and f.status = 'accepted'
    join profiles pr on pr.id = v.user_id
    where pl.neighborhood_id = e.id and pl.merged_into is null
    order by v.score desc limit 1
  ) best on true
  order by best.score desc nulls last, e.d
  limit least(coalesce(p_limit, 6), 12)
$$;

revoke execute on function public.ai_memory_get(uuid) from public, anon, authenticated;
revoke execute on function public.ai_memory_add(uuid, text[]) from public, anon, authenticated;
revoke execute on function public.my_ai_memory() from public, anon;
revoke execute on function public.forget_ai_memory(text) from public, anon;
revoke execute on function public.ai_friend_map(uuid, text) from public, anon, authenticated;
revoke execute on function public.ai_edges(uuid, int) from public, anon, authenticated;
grant execute on function public.ai_memory_get(uuid) to service_role;
grant execute on function public.ai_memory_add(uuid, text[]) to service_role;
grant execute on function public.my_ai_memory() to authenticated;
grant execute on function public.forget_ai_memory(text) to authenticated;
grant execute on function public.ai_friend_map(uuid, text) to service_role;
grant execute on function public.ai_edges(uuid, int) to service_role;
