# Enrichment handoff (Dec 3, 2026)

For the session taking over Pinky's data scraping. Read this first, then `run.py`'s docstring (the stages) and `web.py`'s docstring (the website rules). The `pinky-enrich` skill (`.claude/skills/pinky-enrich/SKILL.md`) is the short version.

## What this is

Pinky (the app in `app/`, NYC social map) has a directory of ~134k shown places (`public.pois`, tier 2 = shown, 3 = notable). Place cards are thin. `scripts/enrich` collects **legally obtainable public facts** for every place, keeps everything **local**, and builds one summary row per place to choose what goes on cards. Nothing has been uploaded to the live database yet.

- Branch: `claude/live-backend`. Worktree: `C:\Users\rober\OneDrive\Documents\places\.claude\worktrees\live-backend`. Run every command from the **worktree root**.
- Commits: `22ef7b8` (the machine), `0d84173` (web v2: read venue sites in full), then the speed commit that adds this file.
- Python 3.12+, stdlib only, no venv.

## Where the data is

| What | Where | Size (Dec 3, 15:38) |
|---|---|---|
| Working DB: matches, Open Data, Wikidata, OSM, `web_sites`, `place_summary`, `fetch_log`, `runs` | `scripts/enrich/out/enrich.sqlite` (gitignored; on OneDrive) | 640 MB |
| Raw store: every fetched page, menu PDF and cover image, zlib | `C:\Users\rober\pinky-enrich\raw.sqlite` (outside OneDrive; env `PINKY_RAW_DB` overrides) | 3.3 GB and growing |
| Logs | `scripts/enrich/out/run.log` (first full run), `scripts/enrich/out/web-v2.log` (current run) | |
| Outputs | `out/place_summary.csv`, `.jsonl`, `out/closed_candidates.csv`, `out/coverage.txt` | |

`out/coverage.txt` currently shows an **old sampled run** (website fields ~0% overall). It is rewritten when `coverage` runs after the web stage.

Raw store table: `raw(url pk, site, kind, status, content_type, bytes, fetched_at, body blob)`, where `body = zlib.compress(bytes)` and `kind` is home/menu/menu2/about/contact/events/menu_pdf/cover/robots. Read a body back with `zlib.decompress(row.body)`.

## Stages (`python scripts/enrich/run.py <stage>`)

export → opendata → wikidata → commons → osm → web → summarize → coverage. `all` runs them in order. **Every stage is resumable.** `fetch_log` records every unit of work, re-running skips finished work, and `--refresh-days D` redoes older rows. Ctrl-C finishes the work in hand. Export, opendata, wikidata, commons and osm finished on the night of Dec 2. **Only `web` is still running**, and `summarize` and `coverage` follow it.

## The web run right now

- Started 14:35 Dec 3 with 32 workers. At 15:37 it had done 19,763 of 40,722 sites (316/min, ETA ~1 h): ok 9,988, dead 3,704, timeout 1,546, robots_disallowed 984, blocked 933, empty 986, parked 477.
- `todo` = sites never fetched, plus "thin" sites (`extract.v` < 2, status ok/empty/redirected), which are read again in full.
- `web_sites` across all runs: 28,383 ok, 13,623 dead, 2,567 blocked, 2,904 robots_disallowed. 11,954 have v2 extracts; 7,737 have a cover image.
- **Speed changes made Dec 3 (this commit), and why:**
  - **Bottleneck:** the run is bound by workers × seconds per site. Each site is robots + home + up to 6 subpages + 2 PDFs + cover, at ≥1 s apart on the same host, so 8+ s a site. Sites are almost all different hosts, so more workers means more throughput at no cost in politeness. The cap went from 32 to `MAX_WORKERS = 160`, and the run restarts with `--workers 128`.
  - **Shared image CDNs** (squarespace-cdn, wixstatic, cloudfront, shopify, wp.com, cloudinary, imgix, bentobox, webflow, amazonaws, wsimg...: the `CDN` regex). They were serialized one at a time across all workers by the per-host lock. Now they get a semaphore of 6 and no gap. Venue hosts keep the 1 lock and the 1 s gap.
  - `TIMEOUT` went from 10 to 6 s, so dead and stalled sites give their worker back sooner.
  - **"Middle out" compression:** zlib now runs on the worker threads (`_keep`), and zlib releases the GIL. The main thread only writes, and the raw DB has `synchronous=normal`, so there is no fsync per site.
- **Restarted 15:39 Dec 3** with 128 workers, detached, 22,459 sites to go. The first 30 s ran at 1,618/min, but those were mostly retries of sites that failed before. A hand check of 10 "timeout" sites with a 20 s timeout found 9 really dead (Cloudflare 522, hanging hosts, broken TLS) and 1 that answered, so the 6 s timeout is not hiding live sites. The steady rate on fresh sites was not yet measured at handoff: read it from the log. Timed-out and errored sites are retried on every run.
- To check the run: `python scripts/enrich/status.py` (process, progress, rate, statuses, store sizes), or `Get-Content scripts/enrich/out/web-v2.log -Tail 3`.

### Stop and restart (safe at any time; finished sites are saved)

```powershell
Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object { $_.CommandLine -match 'run.py (web|summarize|coverage)' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
```

Start detached, so it survives the session that launches it. Run it from the worktree root:

```powershell
Start-Process -WindowStyle Hidden -FilePath cmd.exe -ArgumentList '/c','python scripts/enrich/run.py web --workers 128 >> scripts/enrich/out/web-v2.log 2>&1 && python scripts/enrich/run.py summarize >> scripts/enrich/out/web-v2.log 2>&1 && python scripts/enrich/run.py coverage >> scripts/enrich/out/web-v2.log 2>&1'
```

A hard kill can lose the few sites in flight. They have no `fetch_log` row, so the next run just redoes them.

### Faster still, if wanted (not done)

- **Watch first.** If the log rate stops growing with workers, the main thread (the sqlite writes) or the GIL (HTML parsing in `parse_page`) is the limit. Then batch `save()` across finished futures into one transaction, or move parsing into a `ProcessPoolExecutor`.
- Skip subpages for sites whose home page already has a full JSON-LD menu, to cut requests per site.
- Do **not** lower `GAP` below 1 s for venue hosts, ignore robots.txt, or fetch platforms. Those are Robert's rules (below).

## Rules (from Robert; non-negotiable)

- **Legal sources only:** NYC Open Data, Wikidata/Wikipedia/Commons (credit and license kept), OpenStreetMap (ODbL), and each venue's **own** website. **Never** fetch Google, Yelp, Instagram, TikTok, Facebook, Resy, OpenTable, Tock or other platforms; record their links and IDs only (`NO_FETCH`). Never get around blocks, logins or CAPTCHAs.
- **Politeness:** obey robots.txt (Crawl-delay honored up to 10 s), at most one request at a time per venue host and ≥ 1 s apart, user agent `PinkyPlacesBot/0.1 (+https://pinky.expo.app/support/)`, and never fetch login, cart or account pages (`PRIVATE_PATH`).
- **Venue content:** Robert said on Dec 3, "website photos and wording are not off limits". A venue's own og:image or cover and its own description may be **stored and shown in the app**, credited to the site with a tap through, and removed if the venue asks. This covers the venue's own site only, never platform photos or reviews.
- **Scope:** "scrape and store as much as possible" (Robert, Dec 3). Keep raw bodies, so new fields can be pulled later without visiting the site again.
- **No personal data about individuals** in the extracted fields: no staff names, personal emails or reviews. A business phone and email are fine.
- **Nothing goes to the live DB without Robert's yes.** The `poi_details` migration (`supabase/migrations/20261203000070_poi_details.sql`, about 15–20 MB) and `upload_details.py` are prepared and **not applied**. Ask before applying the migration or running the upload. Never put the Supabase service key anywhere in the repo or the app. The upload uses a one-time secret (see that file's docstring).
- **Never commit** `out/` data, the raw store, or `docs/review-account.local.md`.
- **Windows:** use `encoding="utf-8"` in Python file I/O, and never round-trip source files through PowerShell `Get-Content`/`Set-Content`.
- **Every visible app design change** (cards showing this data) needs Robert's yes first. He picked the **Ledger** card style on Dec 3.

## What's next, in order

1. Let the web run finish. Then `summarize` and `coverage` run automatically. Check `out/coverage.txt` (fields are now from the full run).
2. Review `out/closed_candidates.csv` with Robert: 113 strong candidates as of Dec 2, and the count changes after summarize. Nothing gets re-tiered without his OK.
3. Mock Ledger place cards with real covers and descriptions from the summary, in the app's web preview (`pinky-demo` config in the main checkout's `.claude/launch.json`, port 8097, `EXPO_PUBLIC_MOCK=1`). Show Robert before building.
4. With his OK, apply `20261203000070_poi_details.sql` and run `upload_details.py` (`estimate` → `secret` → `upload` → disarm).
5. Covers: decide hosting. Hotlinking the venue's own URL is the simplest. Copying to Supabase Storage needs the free-tier size checked first (the DB is limited to 500 MB).
6. Re-run monthly with `--refresh-days 30`.

## Related memory and docs

- `docs/PLACE_DATA.md`: the October data plan (Foursquare details, OSM hours, Apple's place card).
- Auto-memory: `pinky-directory.md` (tiers, enrichment history) and `pinky-beli-import.md`.
