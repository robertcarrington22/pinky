-- Search any place in New York by name ("lucali", "joe's pizza"), nearest matches first.

create index pois_name_trgm_idx on pois using gin (name gin_trgm_ops);

create function public.search_pois(p_q text, p_lat double precision, p_lng double precision, p_limit int default 12)
returns table (id text, name text, category place_category, lat double precision, lng double precision,
               address text, distance_m double precision)
language sql stable security definer set search_path = public, extensions as $$
  with here as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography g),
  q as (select trim(p_q) as t)
  select d.id, d.name, d.category, st_y(d.location::geometry), st_x(d.location::geometry), d.address,
         st_distance(d.location, here.g)
  from pois d, here, q
  where length(q.t) >= 2 and d.name ilike '%' || q.t || '%'
  -- Names that start with what you typed beat names that merely contain it; then nearest.
  order by (d.name ilike q.t || '%') desc, st_distance(d.location, here.g)
  limit least(p_limit, 25);
$$;
revoke execute on function public.search_pois(text, double precision, double precision, int) from public;
grant execute on function public.search_pois(text, double precision, double precision, int) to anon, authenticated;
