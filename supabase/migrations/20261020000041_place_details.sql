-- What a place is, for free (Robert, Oct 19, 2026: "no money on data now"; docs/PLACE_DATA.md).
--
--  * pois gains what Foursquare's open directory already knew and our load dropped: the most
--    specific type in a word or two ("Ramen", "Wine bar", "Jazz club"), the website, phone and
--    Instagram, and whether Foursquare marks it closed (closed places leave search).
--  * osm_places: OpenStreetMap's food and drink places with their hours, outdoor seating,
--    takeaway and diet tags. Data © OpenStreetMap contributors (ODbL). It stays in its own table
--    and is matched to our places at read time (name and distance), never copied into ours.
--  * place_details(items): for any place (yours, a friend's, a search result), what both say.
--    Public facts about places, nothing about people, so anyone signed in or not can ask, like
--    search_pois.

alter table public.pois
  add column detail text check (char_length(detail) <= 60),
  add column website text check (char_length(website) <= 300),
  add column tel text check (char_length(tel) <= 40),
  add column instagram text check (instagram ~ '^[a-z0-9._]{1,30}$'),
  add column closed boolean not null default false;

create table public.osm_places (
  osm_id text primary key,                      -- 'n123', 'w456', 'r789'
  name text not null,
  search_name text not null,                    -- private.fold(name), for matching
  location geography(Point, 4326) not null,
  cuisine text,                                 -- OSM's own value: "ramen;japanese"
  hours text,                                   -- OSM opening_hours, parsed on the phone (lib/hours)
  website text,
  phone text,
  outdoor text check (outdoor in ('yes', 'no', 'only', 'limited')),
  takeaway text check (takeaway in ('yes', 'no', 'only', 'limited')),
  wheelchair text check (wheelchair in ('yes', 'no', 'only', 'limited')),
  vegetarian text check (vegetarian in ('yes', 'no', 'only', 'limited')),
  vegan text check (vegan in ('yes', 'no', 'only', 'limited')),
  fetched_on date not null default current_date
);
create index osm_places_location_idx on public.osm_places using gist (location);
alter table public.osm_places enable row level security; -- read through place_details only
revoke all on public.osm_places from anon, authenticated;

-- One place's best match in a table near it: the same name (allowing small differences), within
-- 80 m. Coordinates for the same place differ by a few doors between sources.
create function public.place_details(p_items jsonb)
returns table (key text, poi_id text, detail text, website text, tel text, instagram text, closed boolean,
               osm_id text, hours text, outdoor text, takeaway text, wheelchair text, vegetarian text, vegan text, osm_cuisine text)
language sql stable security definer set search_path = public, extensions, private as $$
  with items as (
    select i->>'key' as key,
           nullif(regexp_replace(coalesce(i->>'poi_id', ''), '^fsq:', ''), '') as poi_id,
           private.fold(coalesce(i->>'name', '')) as fname,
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
    order by (d.id = it.poi_id) desc nulls last, similarity(d.search_name, it.fname) desc, st_distance(d.location, it.g)
    limit 1
  ) f on true
  left join lateral (
    select op.* from osm_places op
    where st_dwithin(op.location, it.g, 80) and similarity(op.search_name, it.fname) > 0.4
    order by similarity(op.search_name, it.fname) desc, st_distance(op.location, it.g)
    limit 1
  ) o on true;
$$;
revoke execute on function public.place_details(jsonb) from public;
grant execute on function public.place_details(jsonb) to anon, authenticated, service_role;

-- Search leaves out places Foursquare marks closed (same signature: shipped builds keep working).
create or replace function public.search_pois(p_q text, p_lat double precision, p_lng double precision, p_limit int default 12)
returns table (id text, name text, category place_category, kind text, lat double precision, lng double precision,
               address text, distance_m double precision)
language sql stable security definer
set search_path = public, extensions
as $$
  with here as (select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography g),
  q as (select private.fold(trim(p_q)) as t)
  select d.id, d.name, d.category, d.kind, st_y(d.location::geometry), st_x(d.location::geometry), d.address,
         st_distance(d.location, here.g)
  from pois d, here, q
  where length(q.t) >= 3 and not d.closed and (d.search_name like '%' || q.t || '%' or q.t <% d.search_name)
  order by
    (d.search_name like q.t || '%') desc,
    (d.search_name like '%' || q.t || '%') desc,
    round((q.t <<-> d.search_name)::numeric, 1),
    st_distance(d.location, here.g)
  limit least(p_limit, 25);
$$;
