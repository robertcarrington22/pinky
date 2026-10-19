-- The smarter search's directory half (app/src/lib/query.ts reads the words; this finds the places).
-- "ramen east village open late" arrives as: types ['Ramen','Noodles'], words ['ramen'] (also
-- counts in the name: "Ivan Ramen"), a spot (the neighborhood's center) and a radius. Results come
-- nearest first with their type and, from OpenStreetMap, their hours, so the phone can say "open
-- late". Closed places never show. Public facts, like search_pois.
create function public.search_directory(
  p_lat double precision, p_lng double precision,
  p_text text default null,
  p_details text[] default null,
  p_words text[] default null,
  p_category text default null,
  p_radius_m int default 3000,
  p_limit int default 25)
returns table (id text, name text, category place_category, kind text, lat double precision, lng double precision,
               address text, distance_m double precision, detail text, hours text, outdoor text)
language sql stable security definer set search_path = public, extensions, private as $$
  with here as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography g),
  q as (select private.fold(trim(coalesce(p_text, ''))) t,
               (select array_agg(private.fold(w)) from unnest(coalesce(p_words, '{}')) w) words),
  hits as (
    select d.*, st_distance(d.location, here.g) dist
    from pois d, here, q
    where not d.closed
      and st_dwithin(d.location, here.g, least(greatest(p_radius_m, 100), 15000))
      and (p_category is null or d.category::text = p_category
           or (p_details is not null and d.detail = any(p_details)))
      and (p_details is null and p_words is null
           or d.detail = any(coalesce(p_details, '{}'))
           or exists (select 1 from unnest(coalesce(q.words, '{}')) w where d.search_name ~ ('(^| )' || w || '( |$)')))
      and (length(q.t) < 3 or d.search_name like '%' || q.t || '%' or q.t <% d.search_name)
    order by (length(q.t) >= 3 and d.search_name like q.t || '%') desc, st_distance(d.location, here.g)
    limit least(p_limit, 40)
  )
  select h.id, h.name, h.category, h.kind, st_y(h.location::geometry), st_x(h.location::geometry), h.address, h.dist,
         h.detail, o.hours, o.outdoor
  from hits h
  left join lateral (
    select op.hours, op.outdoor from osm_places op
    where st_dwithin(op.location, h.location, 80) and similarity(op.search_name, h.search_name) > 0.4
    order by similarity(op.search_name, h.search_name) desc limit 1
  ) o on true
  order by (length((select t from q)) >= 3 and h.search_name like (select t from q) || '%') desc, h.dist;
$$;
revoke execute on function public.search_directory(double precision, double precision, text, text[], text[], text, int, int) from public;
grant execute on function public.search_directory(double precision, double precision, text, text[], text[], text, int, int) to anon, authenticated, service_role;
