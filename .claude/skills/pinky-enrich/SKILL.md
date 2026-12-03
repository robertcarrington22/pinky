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
| One stage | `python scripts/enrich/run.py <export,opendata,wikidata,commons,osm,web,summarize,coverage>` |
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
| Best value per field → `place_summary`, CSV/JSONL, closed candidates, coverage | `summarize.py` |
| Upload card fields to `public.poi_details` (needs Robert's OK) | `upload_details.py` + `supabase/migrations/20261203000070_poi_details.sql` |

Data: `scripts/enrich/out/enrich.sqlite` (gitignored) and the raw store `C:\Users\rober\pinky-enrich\raw.sqlite` (zlib bodies of every page, PDF and cover; env `PINKY_RAW_DB`).

## Speed (web stage)

Throughput is about workers ÷ seconds per site. A site is robots + home + up to 6 subpages + 2 PDFs + cover, at ≥ 1 s apart on its own host. Almost every site is a different host, so **raise workers, not the rate per host** (`MAX_WORKERS` 160, run with 128). Shared image CDNs (`CDN` regex) get 6 parallel and no gap. `TIMEOUT` is 6 s. Compression runs on the workers. If more workers stop helping, the main thread's sqlite writes or the GIL (HTML parsing) is the limit: batch `save()` or move parsing to processes.

## Rules (Robert's; never bend)

- **Sources:** NYC Open Data, Wikidata, Wikipedia and Commons (credited), OSM (ODbL), and the venue's **own** site. **Never** fetch Google, Yelp, Instagram, TikTok, Facebook, Resy, OpenTable, Tock or other platforms (`NO_FETCH`; links and IDs only). Never get around blocks, logins or CAPTCHAs.
- **Politeness:** robots.txt obeyed; one request at a time per venue host, ≥ 1 s apart; honest user agent; no login, cart or account pages.
- **Venue content:** a venue's own photos and wording may be stored and shown (credited, tap through, removed on request). This is Robert's Dec 3 call, and it never extends to platforms.
- **No personal data about individuals** in extracted fields.
- **Nothing reaches the live DB, and no migration is applied, without Robert's explicit yes.** Never put the service key in the repo or app. Never commit `out/` or the raw store.
- **Visible card changes** need Robert's yes; the Ledger style is chosen.
- **Windows:** `encoding="utf-8"` in Python I/O; never round-trip source through PowerShell `Get-Content`/`Set-Content`.
