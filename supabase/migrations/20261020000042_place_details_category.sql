-- place_details: when matching by name and distance (a place with no directory id), prefer a
-- directory place of the same category, so "The Met" (a museum) doesn't take a nearby monument's
-- type. Same signature and results otherwise.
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
  select it.key, f.id, f.detail, f.website, f.tel, f.instagram, coalesce(f.closed, false),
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
