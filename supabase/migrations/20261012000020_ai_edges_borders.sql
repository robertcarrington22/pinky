-- ai_edges, take two: centroids alone missed real neighbors (Williamsburg's nearest
-- neighborhood centroid is ~1.9 km away), so an edge is now a neighborhood that borders one
-- you know (within 300 m) and whose middle is within 2.8 km of it.

create or replace function public.ai_edges(p_user uuid, p_limit int default 6)
returns table (neighborhood text, borough text, next_to text, lat double precision, lng double precision,
               distance_m double precision, friend text, friend_place text, friend_score numeric)
language sql stable security definer set search_path = public, extensions as $$
  with hood as (
    select id, name, borough, geom as g, st_centroid(geom::geometry)::geography as c from neighborhoods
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
    where h.id not in (select id from known)
      and st_dwithin(h.c, k2.c, 2800)          -- close enough to be the next stop
      and st_dwithin(h.g, k2.g, 300)           -- and actually next door (shares a border, or nearly)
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
