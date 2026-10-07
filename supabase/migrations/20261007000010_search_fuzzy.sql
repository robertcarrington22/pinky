-- Search that forgives spelling: "lucalli" finds Lucali, "katzs" finds Katz's.
-- Exact prefix > contains > close spelling (trigram word similarity, pg_trgm's default 0.6
-- threshold; Supabase doesn't allow changing it per function); then nearest.

create or replace function public.search_pois(p_q text, p_lat double precision, p_lng double precision, p_limit int default 12)
returns table (id text, name text, category place_category, lat double precision, lng double precision,
               address text, distance_m double precision)
language sql stable security definer
set search_path = public, extensions
as $$
  with here as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography g),
  q as (select private.fold(trim(p_q)) as t)
  select d.id, d.name, d.category, st_y(d.location::geometry), st_x(d.location::geometry), d.address,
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
