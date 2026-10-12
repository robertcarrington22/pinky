-- The app reads places with plain coordinates (PostgREST would return the geography as
-- binary). Same visibility as the places table: any signed-in user.
create function public.places_info(p_ids uuid[])
returns table (id uuid, name text, category place_category, kind text, address text, lat double precision, lng double precision)
language sql stable security invoker set search_path = public, extensions as $$
  select p.id, p.name, p.category, p.kind, p.address,
         st_y(p.location::geometry), st_x(p.location::geometry)
  from places p
  where p.id = any(p_ids) and p.merged_into is null;
$$;
revoke execute on function public.places_info(uuid[]) from public, anon;
grant execute on function public.places_info(uuid[]) to authenticated;
