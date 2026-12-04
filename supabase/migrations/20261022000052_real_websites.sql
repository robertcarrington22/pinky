-- A place's Website is its own site, not a listing about it (Robert, Oct 22, 2026: "when I
-- clicked on website for Fanelli Cafe, it gave me the wrong link"; the directory had New York
-- Magazine's listing page). Listing, review, delivery and link-shortener sites are dropped, and
-- the card falls back to OpenStreetMap's website, then Apple Maps', then no Website row. Stray
-- invisible characters (zero-width spaces inside "facebook.com") are cleaned. Same place_details signature.

create or replace function private.real_website(p_url text) returns text
language sql immutable set search_path = private, public as $$
  with u as (select nullif(btrim(regexp_replace(coalesce(p_url, ''), '[\u200B-\u200D\uFEFF\s]', '', 'g')), '') url),
  d as (select url, lower(regexp_replace(substring(url from '^(?:https?://)?([^/:?#]+)'), '^www\.', '')) dom from u)
  select case
    when url is null or dom is null then null
    when dom ~ '(^|\.)(nydailynews|citysearch|menupages|grubhub|seamless|ubereats|doordash|postmates|caviar|nymag|newyorkmag|nytimes|villagevoice|eater|timeout|thrillist|infatuation|zagat|yelp|tripadvisor|foursquare|yellowpages|zomato|allmenus|easywayordering|slicelife|beyondmenu|opentable|resy|myspace|bit|goo|tinyurl)\.(com|ly|gl|co|net|org)$' then null
    when dom in ('wix.com', 'squarespace.com', 'wordpress.com', 'blogspot.com', 'facebook.com', 'business.site') and regexp_replace(url, '^https?://', '') !~ '^[^/]+/.+' then null
    else url
  end from d
$$;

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
  select it.key, f.id, f.detail, coalesce(private.real_website(f.website), private.real_website(o.website)), coalesce(nullif(f.tel, ''), nullif(o.phone, '')),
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
