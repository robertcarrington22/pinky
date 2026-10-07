-- Load scripts/fsq/out/pois_nyc.csv into `pois`. Run with psql against the database:
--   psql "$DATABASE_URL" -f scripts/fsq/load_pois.sql
-- Re-runnable: upserts by Foursquare id, and drops POIs no longer in the extract
-- unless a Places place points at them.
begin;

create temp table pois_in (id text, name text, category text, lat double precision, lng double precision, address text);
\copy pois_in from 'scripts/fsq/out/pois_nyc.csv' with (format csv, header true)

insert into pois (id, name, category, location, address)
select id, name, category::place_category, st_setsrid(st_makepoint(lng, lat), 4326)::geography, nullif(address, '')
from pois_in
on conflict (id) do update set
  name = excluded.name, category = excluded.category, location = excluded.location, address = excluded.address;

delete from pois p
where not exists (select 1 from pois_in i where i.id = p.id)
  and not exists (select 1 from places pl where pl.poi_id = p.id);

commit;
analyze pois;
