---
name: pinky-enrich
description: How Pinky's place-data enrichment machine (scripts/enrich) works and how to run, speed up, check or extend it safely. Use when asked about scraping, the web/website stage, place covers, descriptions or menus from venue sites, NYC Open Data, Wikidata, OSM, place_summary, coverage, closed candidates, the raw store, poi_details, or uploading enrichment to the live database.
---

# Pinky enrichment (scripts/enrich)

Collects legally obtainable public facts for every directory place (~134k shown), keeps everything local, and builds one summary per place for the place cards. **Start with `scripts/enrich/HANDOFF.md`.** It has the live state, paths, the restart commands and what's next.

## Run it (from the worktree root)

| Goal | Command |
|---|---|
| How is it doing? | `python scripts/enrich/status.py` (add `--log 10` for log lines) |
| One stage | `python scripts/enrich/run.py <export,opendata,wikidata,commons,osm,web,summarize,coverage,qa>` |
| Are the cards presentable? | `python scripts/enrich/run.py qa`, then read `out/card_qa.md`; for a review, use the `card-qa` agent |
| Everything | `python scripts/enrich/run.py all --workers 128` |
| Redo old rows | add `--refresh-days 30` |
| Try a few | `web --limit 50` or `web --sample 300` |

Every stage is resumable: `fetch_log` marks done work, and a rerun continues where it stopped. Stop it with Ctrl-C or by killing the process; a hard kill loses only the sites in flight. For a long run, launch it detached (`Start-Process`, see HANDOFF.md) so it outlives the session.

## Map of the code

| Piece | File |
|---|---|
| CLI, stage order | `run.py` |
| DB schema, `fetch_log`, `Run`, `Progress`, name matching (0.85 similarity) | `core.py` |
| Directory export (temporary RPC) | `export.py`, `export.sql` |
| NYC Open Data: DOHMH grades, SLA liquor, Dining Out, LPC landmarks, Parks | `opendata.py` |
| Wikidata + Wikipedia summaries; Commons images | `wikidata.py`, `commons.py` |
| OpenStreetMap via Overpass; hours parsing | `osm.py`, `hours.py` |
| Venue websites: robots, HostGate, page parsing, raw store | `web.py` |
| Place photos: reject menus, prep and people, sort room / food / drink / product, cover + strip of at most 5, logos (art / badge) as a cover fallback (tests: `python -m unittest photos_test`); cover order is `COVER_ORDER` in `summarize.py` | `photos.py` |
| Best value per field → `place_summary`, CSV/JSONL, closed candidates, coverage | `summarize.py` |
| Card QA: summary → exactly what the card shows, remove-only checks, report by rule (tests: `python -m unittest card_qa_test`; reviewer: `.claude/agents/card-qa.md`) | `card_qa.py` |
| Card display fields in the app's `PlaceSummary` shape (kind line with neighborhood, hours pattern, cover kind and credit, menu pick, provider names, calm quote, small print); pure formatting, never adds a fact (tests: `display_test`) | `display.py` |
| What the web stage may fetch: redirects to platforms or logins refused, subpages on the never-fetch list skipped (tests: `web_test`) | `web.py` |
| Upload card fields to `public.poi_details` (needs Robert's OK) | `upload_details.py` + `supabase/migrations/20261203000070_poi_details.sql` |

Data: `scripts/enrich/out/enrich.sqlite` (gitignored) and the raw store `C:\Users\rober\pinky-enrich\raw.sqlite` (zlib bodies of every page, PDF and cover; env `PINKY_RAW_DB`).

## Speed (web stage)

Throughput is about workers ÷ seconds per site. A site is robots + home + up to 6 subpages + 2 PDFs + cover, at ≥ 1 s apart on its own host. Almost every site is a different host, so **raise workers, not the rate per host** (`MAX_WORKERS` 160, run with 128). Shared image CDNs (`CDN` regex) get 6 parallel and no gap. `TIMEOUT` is 6 s. Compression runs on the workers. Measured Dec 3: 32 workers ran 315 sites/min, 128 workers ran ~960/min, with the process at ~1.3–1.6 CPU cores. So the GIL (HTML parsing) is near its ceiling, and more than 128 workers would add little.

**The real ceiling is shared hosting, not the GIL.** Shopify (23.227.38.x) and Squarespace (198.185.159.x, 198.49.23.x) host thousands of venue sites on a few IPs and answer **429** when our total traffic is too high. `Valve` (per IPv4 /24) caps them at 4 in flight. Any other range halves its limit and pauses 30–60 s once two of its sites say 429. A 429 is retried once after the wait; a site still at 429 is saved `rate_limited` and retried next run. Never raise `PLATFORM_START` or treat 429 as something to push through; the run log prints `throttled ranges` every 5 minutes. If the GIL ever becomes the limit, move `parse_page` into a `ProcessPoolExecutor` before adding workers.

## Rules (Robert's; never bend)

- **Sources:** NYC Open Data, Wikidata, Wikipedia and Commons (credited), OSM (ODbL), and the venue's **own** site. **Never** fetch Google, Yelp, Instagram, TikTok, Facebook, Resy, OpenTable, Tock or other platforms (`NO_FETCH`; links and IDs only). Never get around blocks, logins or CAPTCHAs.
- **Politeness:** robots.txt obeyed; one request at a time per venue host, ≥ 1 s apart; honest user agent; no login, cart or account pages.
- **Redirects and links count too:** a venue site that redirects to Facebook, Instagram, Google, Resy… is not followed (`_NoBadRedirect`), and every subpage passes `_fetchable()`. After a run, `python scripts/enrich/rawcheck.py` lists raw pages and stored subpages the rules now refuse; `--apply` deletes them, only with Robert's OK (Dec 4: 18 platform pages deleted; 133 older pages, mostly password walls and login redirects, await his OK).
- **Not the venue's own site:** generated directory pages (edan.io and look-alikes, NetWaiter…) are in `NO_FETCH`; Google Maps photos (`MAPS_PHOTO`) are never fetched; a redirect to cujo.io is the home ISP's security filter (`isp_blocked`), not the site.
- **Venue content:** a venue's own photos and wording may be stored and shown (credited, tap through, removed on request). This is Robert's Dec 3 call, and it never extends to platforms.
- **No personal data about individuals** in extracted fields, and no photos of people (faces): `photos.py` drops them.
- **Photos (Robert, Dec 3): never guess a picture's description.** A caption is only the venue's own `<figcaption>`; otherwise the card shows "Photo from <host>". Restaurants, bars and cafes get plated food, drinks or the room only: no ingredients, prep, tools or barware, and if the words can't tell, leave the photo out. Images hosted by a platform (Instagram widgets, Google Maps photos) are never picked or fetched. Any pixel-level check needs Robert's yes.
- **Photos are judged from the page, not fetched to be judged.** A pixel check (blur, faces) needs Robert's OK first.
- **Nothing reaches the live DB, and no migration is applied, without Robert's explicit yes.** Never put the service key in the repo or app. Never commit `out/` or the raw store.
- **Visible card changes** need Robert's yes; the Ledger style is chosen.
- **Windows:** `encoding="utf-8"` in Python I/O; never round-trip source through PowerShell `Get-Content`/`Set-Content`.
