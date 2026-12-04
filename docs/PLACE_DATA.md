# Place data: what a place is, and where we learn it (Oct 19, 2026)

Robert asked for "gentle features": more description of a place, better search, more info (price, category, cuisine), and to "think deeply about the best data". This is the data plan behind proposals 1–3 on the dev board. Nothing here is built; 3b and 3c need his call.

## What we have today

- **Directory:** Foursquare Open Source Places (Apache-2.0), NYC extract (`scripts/fsq/extract_nyc.py`) into `pois`: id (the fsq_place_id), name, category, kind, location, address. The raw NYC rows are 695,944 places, 104,994 of them food and drink.
- **We throw away the cuisine.** Foursquare's labels go down to the cuisine ("Dining and Drinking > Restaurant > Asian Restaurant > Ramen Restaurant"). 55,762 NYC food and drink places carry a label below "Restaurant"; 13,139 are only "Restaurant". The extract collapses all of it into ~30 icon kinds (`app/src/lib/kinds.ts`). Most common labels: Deli 9,236, Bar 5,821, Pizzeria 5,587, Coffee Shop 5,376, Bakery 5,050, Chinese 4,522, Café 4,403, Mexican 3,293, Italian 3,032, American 2,859.
- **Also dropped by the extract:** website, phone, Instagram, and Foursquare's `date_closed` and `date_refreshed` (the local cache, `scripts/fsq/out/nyc_raw.parquet`, kept only id, name, lat, lng, address, labels; a fresh download is needed).
- **Verified facts:** `place_facts` (migration `*_ai_fast_path.sql`), built for Pinky+: hours, price per person (all-in), walk-in or book, vibe, known_for (our words, ≤160 chars), good_for, closed, sources, checked_on. Service role only today.
- **Pinky's own:** your and friends' scores and shared notes; the community score (`leaderboard_city`).

## Built (Oct 19–20)

- **Live data:** `pois.detail` (the type: "Ramen", "Speakeasy"), `website`, `tel`, `instagram`, `closed` for 191,200 of 213,541 directory places (`scripts/fsq/extract_details.py`, Foursquare release 2026-10-15; 1,208 closed places left search). `osm_places`: 19,830 NYC food and drink places, 9,786 with hours (`scripts/osm/extract_osm.py`, Overpass, Oct 19). Loaded with `scripts/fsq/upload_details.py` and `details_loader.sql` (temporary, torn down).
- **Server:** `place_details(items)` (migrations 041, 042) matches any place to both sources by directory id, or by name and spot with the same category first. `search_directory(...)` (043) finds directory places by type or the word in the name, near a spot, with OpenStreetMap hours. Both are public facts, granted to anon like `search_pois`.
- **App:** the place card's top line says the type ("Speakeasy · Chinatown"), then hours in the city's time ("Closed · opens 6 PM", `lib/hours`, `lib/city`), outdoor seating, takeaway and vegetarian, then Website · Call · Instagram, with "© OpenStreetMap contributors" when OSM is shown. The map's search reads a whole thought (`lib/query`): kind, neighborhood, friend, open now or late, as tags you tap off.
- **To refresh:** rerun both extracts monthly and the loader. OSM hours age; the card says what OSM says.
- **Apple's card (3c), built Oct 21 for build 15:** a local module, `app/modules/apple-place-card` (MKLocalSearch by name near the spot, the closest match within 250 m, then `MKMapItemDetailViewController` as a sheet, iOS 18+). The place card's "Photos, menu and more · Apple Maps" opens it; older iOS, no match and the web preview open Apple Maps. Nothing from it is stored.
- **Not yet:** price in Pinky's own data (no free source), a one-line description (needs 3b, paid).

## Robert's call (Oct 19): no money on data for now; try OpenStreetMap

So 3b (our paid researcher for every place) and 3e (Foursquare's paid details) are on hold. The free plan is 3a (Foursquare's cuisine, which we already have) plus OpenStreetMap for facts, and 3c (Apple's card) with a later build.

**OpenStreetMap in New York, measured Oct 19** (Overpass, the five boroughs' box, amenity restaurant, cafe, bar, pub, fast food, ice cream, beer garden):

| Tag | Places | Share |
|---|---|---|
| food and drink places in OSM | 20,268 | |
| cuisine | 14,735 | 73% |
| opening_hours | 9,946 | 49% |
| phone | 10,788 | 53% |
| website | 9,583 | 47% |
| takeaway | 6,336 | 31% |
| outdoor_seating | 3,597 | 18% |
| wheelchair | 2,451 | 12% |
| diet:vegetarian | 829 | 4% |
| reservation | 724 | 4% |
| description | 209 | 1% |

So OSM knows about a fifth as many places as Foursquare (105,000), but for the ones it knows, it often has **hours** (about 10,000 places) and **outdoor seating**. It has almost no price, booking or description. Good for: "open now / open late", hours on the card, outdoor seating, takeaway, vegetarian where tagged. Not for: price, a one-line description.

**How to use it cleanly (ODbL):** keep OSM in its own table (`osm_places`: osm id, name, location, the tags above, fetched date), matched to our places at read time by name and distance (under ~60 m). Show it with "© OpenStreetMap contributors" (the support page already credits OSM). Don't copy OSM values into `pois` or `places`; if the matched table is ever a derivative database, we'd share that table under ODbL, which is fine (it's public facts, no user data). Refresh monthly from a planet extract or Overpass.

## The plan: layers, each doing what it's best at

| | Source | Gives | Cost | Notes |
|---|---|---|---|---|
| 3a | Foursquare OS (have it) | cuisine, website, phone, Instagram; drop closed places | free | Add `cuisine text` to `pois` and `places`; keep the Foursquare leaf label, cleaned ("Ramen Restaurant" → "Ramen"). Re-extract with the extra columns. |
| 3b | Our researcher (have it) | price per person, walk-in or book, one line known for, room, good for | a few cents a place, paid once, shared by everyone | Research on first add or open, recheck every 90 days. Readable by everyone through an RPC (facts are about places, not people). Measure real cost on the first 500 places before committing. |
| 3c | Apple MapKit (iOS 18 place card) | hours, menu, photos, phone, always current | free | Native module (map item lookup by name + coordinate, then Apple's detail sheet). Needs a build. Web preview just links out. |
| 3d | Pinky (have it) | friends' scores and notes, community score | free | The personal layer; already on the server. |
| 3e | Foursquare Places API, Premium fields | price tier, hours, tips, photos, by the same fsq id | ~$18.75 per 1,000 lookups, no free allowance | Only if 3b proves too slow or patchy. Check caching terms first. |

**Added Oct 22, 2026: Overture Maps** (places theme, release 2026-10-21.0, CDLA-Permissive-2.0; credit "Overture Maps Foundation"). Fills a website or Instagram for directory places that had none, matched by name and spot (within 60 m) and kept only when the site's address shares a word with the name (`scripts/overture/`). Listing, review and delivery links are dropped everywhere (`private.real_website`). 10,027 places gained one; the directory now has a real website for 91,400 of 212,000 places. Apple Maps fills the rest on iPhone (build 17).

**Ruled out:** Google Places (its terms bar its content next to a non-Google map, and storage is limited; our web map is MapLibre), Yelp (star ratings first, short caching; Pinky isn't a ranker), OpenStreetMap as a main source (sparse hours in NYC; ODbL share-alike if merged into our directory).

## How it shows (gentle)

- Place card, under the name: `Ramen · about $35 a person · walk-in`, then one line in our words (serif), then at most three quiet facts ("Counter seats", "Open till 11"), then "Hours, menu and photos on Apple Maps". Friends' notes stay below. No stars, no review counts.
- Lists and search rows: `Ramen · $35 · East Village`.

## Search (proposal 2)

- Parse the query on the phone (`lib/query.ts`, pure and tested) into: kind or cuisine (with synonyms: coffee ↔ café, drinks → bars), neighborhood (our 358 names), people (friends' names), price ("cheap", "under $30"), time ("open late", "brunch"), and the rest as free text.
- One server RPC ranks by match × who vouched (you, friends' 8+, the community) × distance, and returns why each result matched. Recognized words show as removable tags.
- Needs 3a for cuisine; price and time filters need 3b.

Sources checked Oct 19, 2026: [Foursquare pricing](https://foursquare.com/pricing/), [Foursquare Pro vs Premium fields](https://app.getcamino.ai/learn/foursquare-places-api-pricing), [Google Maps Service Terms](https://cloud.google.com/maps-platform/terms/maps-service-terms), [MapKit map item detail](https://developer.apple.com/documentation/swiftui/view/mapitemdetailpopover(item:displaysmap:attachmentanchor:)).
