-- What a directory place's card shows, from scripts/enrich (first written Dec 2, 2026; reshaped
-- Dec 8, before it was ever applied, to carry the whole card).
--
-- The enrichment pipeline keeps every raw source LOCAL (scripts/enrich/out/enrich.sqlite). Its
-- card QA (card_qa.py, `python run.py qa`) turns each place's summary into exactly what the card
-- shows, after its remove-only checks, in the shape app/src/lib/placeCard.ts reads (PlaceSummary):
-- website, phone, Instagram, the cover and its credit, the kind line, hours and their pattern,
-- booking, pickup, menu links, the venue's photos, a line in the venue's own words, Good to know
-- and the small print (health grade, liquor, outdoor tables, landmark, "Here since", price...,
-- each with its source). Only that card lands here, one row per place, as `card`.
-- Facts about places, never about people: no reviews, ratings or personal data.
--
-- One jsonb column rather than a column per fact: the card's shape is still growing (covers,
-- photo strips and quotes came after Dec 2), and the app reads the card whole. Search filters
-- that need a fact (full bar, outdoor) can get their own column later.
--
-- Size: ~134k rows, ~200 B to 3 KB of card each; scripts/enrich/upload_details.py estimate
-- prints the figure before any upload (about 45 MB on the Dec 4 cards).
--
-- Writes only through load_poi_details(), guarded by a one-time secret whose sha256 sits in
-- private.poi_details_secret (empty here, so the loader is inert until someone inserts a hash,
-- and emptied again after each upload). No service key needed, none in the app.

create table public.poi_details (
  poi_id text primary key references public.pois(id) on delete cascade,
  card jsonb not null check (jsonb_typeof(card) = 'object' and octet_length(card::text) <= 20000),
  built_on date not null default current_date
);

alter table public.poi_details enable row level security;
revoke all on public.poi_details from public, anon, authenticated;
grant select on public.poi_details to anon, authenticated;
create policy "poi details are public facts" on public.poi_details for select to anon, authenticated using (true);

create table private.poi_details_secret (hash text not null);
revoke all on private.poi_details_secret from public, anon, authenticated;

-- rows: [[poi_id, card, built_on], ...]; rows for places no longer in the directory are skipped.
create function public.load_poi_details(secret text, rows jsonb) returns int
language plpgsql security definer set search_path = public, extensions, private as $$
declare n int;
begin
  if not exists (select 1 from private.poi_details_secret where hash = encode(extensions.digest(secret, 'sha256'), 'hex')) then
    raise exception 'nope';
  end if;
  insert into public.poi_details as d (poi_id, card, built_on)
    select r->>0, r->1, coalesce((nullif(r->>2, ''))::date, current_date)
    from jsonb_array_elements(rows) r
    where jsonb_typeof(r->1) = 'object' and exists (select 1 from public.pois p where p.id = r->>0)
  on conflict (poi_id) do update set card = excluded.card, built_on = excluded.built_on;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.load_poi_details(text, jsonb) from public, authenticated;
grant execute on function public.load_poi_details(text, jsonb) to anon;
