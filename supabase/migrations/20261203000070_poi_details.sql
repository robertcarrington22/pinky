-- Card-worthy public facts about directory places, curated from scripts/enrich (Dec 2, 2026).
--
-- The enrichment pipeline keeps every raw source LOCAL (scripts/enrich/out/enrich.sqlite) and
-- builds a per-place summary; only the few fields a place card shows land here, one compact row
-- per place. Facts about places, never about people: no reviews, ratings or personal data.
--
--   photo_*        a freely licensed Wikimedia Commons photo (800 px thumb) with its credit and
--                  license, shown with the photo ("Jane Doe / Wikimedia Commons, CC BY-SA 4.0")
--   opened_year    from Wikidata, the place's own site (JSON-LD foundingDate or "since 1888")
--   hours          {"mon": [["17:00","23:00"]], ...}, the shape of place_facts.hours
--   price_range    as the place's site states it ("$$", "$20-40")
--   booking_*      the place's own booking link (Resy, OpenTable, Tock, SevenRooms...)
--   menu_url       the place's own menu page or PDF
--   health_grade   NYC DOHMH letter grade (A/B/C) and its date
--   liquor         NY SLA license: full_bar or beer_wine
--   outdoor        an issued Dining Out NYC (sidewalk/roadway) license, or OSM outdoor_seating
--   landmark       "NYC Landmark", "Scenic Landmark", or the historic district's name
--   wikipedia_url  for "Read more" (the blurb itself is rewritten in our words, never copied)
--   sources        source families behind the row (dohmh, sla, dining_out, lpc, wikidata,
--                  wikipedia, commons, osm, web), for credits and refreshes
--
-- Size (measured on the Dec 2 test run, projected to the full web crawl): ~50k rows at ~150-250
-- bytes of data each, about 15-20 MB with the primary key index (the open data alone: 30k rows,
-- 7.4 MB). scripts/enrich/upload_details.py estimate prints the exact figure before any upload.
--
-- Writes only through load_poi_details(), guarded by a one-time secret whose sha256 sits in
-- private.poi_details_secret (empty here, so the loader is inert until someone inserts a hash),
-- like the Overture and Foursquare loaders. No service key needed, none in the app.

create table public.poi_details (
  poi_id text primary key references public.pois(id) on delete cascade,
  photo_url text check (char_length(photo_url) <= 500),
  photo_credit text check (char_length(photo_credit) <= 200),
  photo_license text check (char_length(photo_license) <= 40),
  opened_year smallint check (opened_year between 1600 and 2100),
  hours jsonb,
  price_range text check (char_length(price_range) <= 20),
  booking_url text check (char_length(booking_url) <= 400),
  booking_provider text check (char_length(booking_provider) <= 20),
  menu_url text check (char_length(menu_url) <= 400),
  health_grade char(1) check (health_grade in ('A', 'B', 'C')),
  health_grade_date date,
  liquor text check (liquor in ('full_bar', 'beer_wine')),
  outdoor boolean,
  landmark text check (char_length(landmark) <= 120),
  wikipedia_url text check (char_length(wikipedia_url) <= 300),
  sources text[] not null default '{}',
  checked_on date not null default current_date
);

alter table public.poi_details enable row level security;
revoke all on public.poi_details from public, anon, authenticated;
grant select on public.poi_details to anon, authenticated;
create policy "poi details are public facts" on public.poi_details for select to anon, authenticated using (true);

create table private.poi_details_secret (hash text not null);

-- rows: [[poi_id, photo_url, photo_credit, photo_license, opened_year, hours, price_range,
--         booking_url, booking_provider, menu_url, health_grade, health_grade_date, liquor,
--         outdoor, landmark, wikipedia_url, sources, checked_on], ...]
create function public.load_poi_details(secret text, rows jsonb) returns int
language plpgsql security definer set search_path = public, extensions, private as $$
declare n int;
begin
  if not exists (select 1 from private.poi_details_secret where hash = encode(extensions.digest(secret, 'sha256'), 'hex')) then
    raise exception 'nope';
  end if;
  insert into public.poi_details as d
    select r->>0, nullif(r->>1, ''), nullif(r->>2, ''), nullif(r->>3, ''), (nullif(r->>4, ''))::smallint,
           case when jsonb_typeof(r->5) = 'object' then r->5 end, nullif(r->>6, ''), nullif(r->>7, ''), nullif(r->>8, ''),
           nullif(r->>9, ''), nullif(r->>10, ''), (nullif(r->>11, ''))::date, nullif(r->>12, ''),
           case when jsonb_typeof(r->13) = 'boolean' then (r->>13)::boolean end, nullif(r->>14, ''), nullif(r->>15, ''),
           coalesce(array(select jsonb_array_elements_text(r->16)), '{}'), coalesce((nullif(r->>17, ''))::date, current_date)
    from jsonb_array_elements(rows) r
    where exists (select 1 from public.pois p where p.id = r->>0)
  on conflict (poi_id) do update set
    photo_url = excluded.photo_url, photo_credit = excluded.photo_credit, photo_license = excluded.photo_license,
    opened_year = excluded.opened_year, hours = excluded.hours, price_range = excluded.price_range,
    booking_url = excluded.booking_url, booking_provider = excluded.booking_provider, menu_url = excluded.menu_url,
    health_grade = excluded.health_grade, health_grade_date = excluded.health_grade_date, liquor = excluded.liquor,
    outdoor = excluded.outdoor, landmark = excluded.landmark, wikipedia_url = excluded.wikipedia_url,
    sources = excluded.sources, checked_on = excluded.checked_on;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.load_poi_details(text, jsonb) from public, authenticated;
grant execute on function public.load_poi_details(text, jsonb) to anon;
