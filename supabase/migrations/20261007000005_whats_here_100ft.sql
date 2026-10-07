-- "What's here?" within ~100 ft, and places only visible when they're not someone's private pin.

-- A place is visible to `viewer` if it's a real business (from the POI directory),
-- if the viewer or someone they can see has been there, or if 3+ people have.
create function private.place_visible(viewer uuid, pid uuid) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from places p where p.id = pid and p.poi_id is not null)
      or exists (select 1 from visits v where v.place_id = pid and not v.only_me
                 and (v.user_id = viewer or private.can_see(viewer, v.user_id)))
      or (select count(*) from visits v where v.place_id = pid and not v.only_me) >= 3;
$$;
revoke execute on function private.place_visible(uuid, uuid) from public, anon;
grant execute on function private.place_visible(uuid, uuid) to authenticated;

drop policy places_read on places;
create policy places_read on places for select to authenticated using (private.place_visible(auth.uid(), id));

-- ~100 ft first; widen to ~260 ft only if fewer than three places answer.
-- Security definer so the signed-out demo can read the public directory; it only ever
-- returns POIs and places the caller is allowed to see.
drop function public.nearby_pois(double precision, double precision, int);
create function public.nearby_pois(p_lat double precision, p_lng double precision, radius_m int default 30)
returns table (id text, place_id uuid, name text, category place_category, lat double precision, lng double precision,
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
      select p.id::text as id, p.id as place_id, p.name, p.category,
             st_y(p.location::geometry) as lat, st_x(p.location::geometry) as lng,
             p.address, st_distance(p.location, here) as distance_m, p.poi_id
      from places p
      where p.merged_into is null and st_dwithin(p.location, here, r)
        and auth.uid() is not null and private.place_visible(auth.uid(), p.id)
    ),
    directory as (
      select d.id, null::uuid, d.name, d.category, st_y(d.location::geometry), st_x(d.location::geometry),
             d.address, st_distance(d.location, here)
      from pois d
      where st_dwithin(d.location, here, r)
        and not exists (select 1 from known k where k.poi_id = d.id or lower(k.name) = lower(d.name))
    )
    select x.* from (
      select k.id, k.place_id, k.name, k.category, k.lat, k.lng, k.address, k.distance_m from known k
      union all
      select * from directory
    ) x
    order by x.distance_m
    limit 8;
end $$;
revoke execute on function public.nearby_pois(double precision, double precision, int) from public;
grant execute on function public.nearby_pois(double precision, double precision, int) to anon, authenticated;
