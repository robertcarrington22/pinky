-- Search that names a kind of place ("ramen east village open late") timed out when the database
-- was cold (Robert, Oct 22, 2026: "search does not accommodate ramen east village open late"):
-- every directory place within the radius (thousands in Manhattan) built and ran one regex per
-- word, and the 3 s limit for signed-out calls cut it off. Now the words are one pattern, built
-- once, and the directory table is kept in map order (clustered on its location index) so a
-- neighborhood reads a few hundred pages instead of thousands. Same signature and results.

create or replace function public.search_directory(
  p_lat double precision, p_lng double precision, p_text text default null, p_details text[] default null,
  p_words text[] default null, p_category text default null, p_radius_m integer default 3000, p_limit integer default 25)
returns table(id text, name text, category place_category, kind text, lat double precision, lng double precision,
              address text, distance_m double precision, detail text, hours text, outdoor text)
language sql stable security definer
set search_path to 'public', 'extensions', 'private'
as $function$
  with here as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography g),
  q as (
    select private.fold(trim(coalesce(p_text, ''))) t,
           -- The words as one whole-word pattern, regex characters escaped.
           (select '(^| )(' || string_agg(regexp_replace(private.fold(w), '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g'), '|') || ')( |$)'
              from unnest(coalesce(p_words, '{}')) w where length(trim(w)) > 0) rx
  ),
  hits as (
    select d.*, st_distance(d.location, here.g) dist
    from pois d, here, q
    where not d.closed
      and st_dwithin(d.location, here.g, least(greatest(p_radius_m, 100), 15000))
      and (p_category is null or d.category::text = p_category
           or (p_details is not null and d.detail = any(p_details)))
      and (p_details is null and p_words is null
           or d.detail = any(coalesce(p_details, '{}'))
           or (q.rx is not null and d.search_name ~ q.rx))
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
$function$;

-- Keep the directory in map order (already done once on live; this repeats it on a fresh database).
cluster public.pois using pois_location_idx;
analyze public.pois;

-- Place details: a website and phone from OpenStreetMap when the directory has none, so more
-- cards link straight to the place (Oct 22: "the place card should contain Instagram, website").
create or replace function public.place_details(p_items jsonb)
returns table (key text, poi_id text, detail text, website text, tel text, instagram text, closed boolean,
               osm_id text, hours text, outdoor text, takeaway text, wheelchair text, vegetarian text, vegan text, osm_cuisine text)
language sql stable security definer set search_path = public, extensions, private as $$
  with items as (
    select i->>'key' as key,
           nullif(regexp_replace(coalesce(i->>'poi_id', ''), '^fsq:', ''), '') as poi_id,
           private.fold(coalesce(i->>'name', '')) as fname,
           nullif(i->>'category', '') as cat,
           st_setsrid(st_makepoint((i->>'lng')::float8, (i->>'lat')::float8), 4326)::geography as g
    from jsonb_array_elements(p_items) with ordinality as x(i, n)
    where n <= 60 and i->>'key' is not null and i ? 'lat' and i ? 'lng'
  )
  select it.key, f.id, f.detail, coalesce(nullif(f.website, ''), nullif(o.website, '')), coalesce(nullif(f.tel, ''), nullif(o.phone, '')),
         f.instagram, coalesce(f.closed, false),
         o.osm_id, o.hours, o.outdoor, o.takeaway, o.wheelchair, o.vegetarian, o.vegan, o.cuisine
  from items it
  left join lateral (
    select d.* from pois d
    where (it.poi_id is not null and d.id = it.poi_id)
       or (it.poi_id is null and st_dwithin(d.location, it.g, 80) and similarity(d.search_name, it.fname) > 0.45)
    order by (d.id = it.poi_id) desc nulls last, (d.category::text = it.cat) desc nulls last,
             similarity(d.search_name, it.fname) desc, st_distance(d.location, it.g)
    limit 1
  ) f on true
  left join lateral (
    select op.* from osm_places op
    where st_dwithin(op.location, it.g, 80) and similarity(op.search_name, it.fname) > 0.4
    order by similarity(op.search_name, it.fname) desc, st_distance(op.location, it.g)
    limit 1
  ) o on true;
$$;
