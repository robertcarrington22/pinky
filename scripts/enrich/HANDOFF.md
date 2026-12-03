# Enrichment handoff (Dec 3, 2026)

For the session taking over Pinky's data scraping. Read this first, then `run.py`'s docstring (the stages) and `web.py`'s docstring (the website rules). The `pinky-enrich` skill (`.claude/skills/pinky-enrich/SKILL.md`) is the short version.

## What this is

Pinky (the app in `app/`, NYC social map) has a directory of ~134k shown places (`public.pois`, tier 2 = shown, 3 = notable). Place cards are thin. `scripts/enrich` collects **legally obtainable public facts** for every place, keeps everything **local**, and builds one summary row per place to choose what goes on cards. Nothing has been uploaded to the live database yet.

- Branch: `claude/live-backend`. Worktree: `C:\Users\rober\OneDrive\Documents\places\.claude\worktrees\live-backend`. Run every command from the **worktree root**.
- Commits: `22ef7b8` (the machine), `0d84173` (web v2: read venue sites in full), `b0955a3` (speed, this file), `6e64041` (slow down for shared-host 429s), `b3b6697` (generated directory sites are platforms; the closed check reads site text again).
- Python 3.12+, stdlib only, no venv.

## Where the data is

| What | Where | Size (Dec 3, 16:10) |
|---|---|---|
| Working DB: matches, Open Data, Wikidata, OSM, `web_sites`, `place_summary`, `fetch_log`, `runs` | `scripts/enrich/out/enrich.sqlite` (gitignored; on OneDrive) | ~780 MB |
| Raw store: every fetched page, menu PDF and cover image, zlib | `C:\Users\rober\pinky-enrich\raw.sqlite` (outside OneDrive; env `PINKY_RAW_DB` overrides) | 6.3 GB and growing |
| Logs | `scripts/enrich/out/run.log` (first full run), `scripts/enrich/out/web-v2.log` (current run) | |
| Outputs | `out/place_summary.csv`, `.jsonl`, `out/closed_candidates.csv`, `out/coverage.txt`, `out/report-2026-12-03.md` (for Robert) | |

`out/coverage.txt` is from the full web pass (16:12 Dec 3). It's rewritten when `coverage` runs again after the retry pass.

Raw store table: `raw(url pk, site, kind, status, content_type, bytes, fetched_at, body blob)`, where `body = zlib.compress(bytes)` and `kind` is home/menu/menu2/about/contact/events/menu_pdf/cover/robots. Read a body back with `zlib.decompress(row.body)`.

## Stages (`python scripts/enrich/run.py <stage>`)

export → opendata → wikidata → commons → osm → web → summarize → coverage. `all` runs them in order. **Every stage is resumable.** `fetch_log` records every unit of work, re-running skips finished work, and `--refresh-days D` redoes older rows. Ctrl-C finishes the work in hand. Export, opendata, wikidata, commons and osm finished on the night of Dec 2; the full web pass finished at 16:04 Dec 3. A web **retry pass** for 429'd sites is running, and `summarize` and `coverage` follow it.

## The web run (state at 16:15 Dec 3)

- **The full pass is done.** The 128-worker run (15:39–16:04) read all 22,459 remaining sites at a steady ~960 sites/min (900/min overall). Summarize and coverage ran after it, and again at 16:12 with the fixes below. Robert's report is `out/report-2026-12-03.md`. `out/coverage.txt` and `out/closed_candidates.csv` are current.
- **A retry pass is running now, detached**, started 16:05:56: `web --workers 128`, then `summarize`, then `coverage`, appending to `out/web-v2.log`. It holds 5,868 sites: timeouts and errors (retried on every run) plus ~3,400 sites that got **HTTP 429** from shared hosts. The timeouts went in the first two minutes. The 429 sites go slowly on purpose: at 16:11 the valves had Squarespace (198.49.23, 198.185.159) at 1 request in flight, Shopify (23.227.38) at 2 and Vercel (76.76.21) at 1. Expect hours, not minutes. It's resumable, so stopping and restarting it is harmless.
- `web_sites` after the full pass: ~31.5k places with a working site, 13.8k dead, 8.8k blocked or robots-disallowed (the 429s are among them until the retry ends).

### What changed today after the handoff, and why

- **Speed measured.** 32 workers ran 315 sites/min; 128 workers ran ~960/min (7.5 sites/min per worker, against 9.8). The process used 1.3–1.6 CPU cores, so the GIL (pure-Python HTML parsing) is near its ceiling. More workers would add little, and sqlite saves were not the limit. Moving `parse_page` into a `ProcessPoolExecutor` was **not** done: the binding limit is shared hosts (next point), and a full monthly pass already takes under an hour.
- **Shared hosts answer 429** (commit `6e64041`). Shopify and Squarespace serve thousands of venue sites from a few IPs. With 128 workers they answered 429 to ~3,400 sites, which were saved as `blocked` and so never retried. Now `web.py` has a `Valve` per IPv4 /24. Shopify and Squarespace start at 4 in flight. Any range halves its limit and pauses for Retry-After (30–60 s) once two of its sites answer 429, and grows back by 1 per 50 successes, up to 16. A 429 is retried once after the wait, and that host's gap becomes ≥ 5 s. A site still at 429 is saved `rate_limited` (fetch_log `error`), so it's retried next run, and old `blocked`+429 rows are queued again. The log prints `throttled ranges {range: (limit, in flight)}` every 5 minutes. Don't raise `PLATFORM_START` to go faster.
- **Generated directory sites are platforms** (commit `b3b6697`). About 400 places' "websites" were auto-generated pages, not the venue's own: edan.io and its redirectors (jany.io, keeq.io…), which copy Google Maps data under coupon ads with stock "covers", plus gastrobars/mybistro/bestcafes/all-cafes (Yelp data), restaurants-us.com and NetWaiter (stock covers). Dead ones too: hub.biz, cujo.io, business.site, placeweb.site. All are in `NO_FETCH`, and `summarize` ignores rows already fetched from them. On Robert's OK (Dec 3, 16:20) their 923 raw pages (49 MB) were deleted and their `web_sites` rows cleared (`platform`, empty extract and text).
- **The closed check works again.** `summarize` read page text from `extract`, but v2 keeps it in `web_sites.text_snippet`, so "site says we've closed" never fired. It's fixed. It counts as strong only within the first 4,000 characters and not for an anniversary ("thank you for 100 years"). Each reason quotes the sentence, since about half the strong site-text hits are history or another branch. There are now 177 strong candidates (122 tier 3) and 17,321 weak ones, nearly all "website dead" alone.
- **ISP filter, not parking.** 414 sites "parked" on cujo.io were really `block.charter-prod.hosted.cujo.io/warn.html`, the home connection's Spectrum Security Shield flagging the domain as unsafe. `site_status` is now `isp_blocked` (`ISP_BLOCK`), shown as `unsafe` and given a weak closed reason. They aren't retried, since this connection will always get the warning.
- **Google Maps photos are never fetched** (`MAPS_PHOTO`: googleusercontent/ggpht `/p/`, `/gps-cs`, `/grass-cs`…). Generated pages and two venue sites used them as covers; all 31 were deleted. A venue's own Blogger or Google Sites images stay allowed.

To check the run: `python scripts/enrich/status.py` (process, progress, rate, statuses, store sizes), or `Get-Content scripts/enrich/out/web-v2.log -Tail 3`.

### Stop and restart (safe at any time; finished sites are saved)

```powershell
Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object { $_.CommandLine -match 'run.py (web|summarize|coverage)' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
```

Start detached, so it survives the session that launches it. Run it from the worktree root:

```powershell
Start-Process -WindowStyle Hidden -FilePath cmd.exe -ArgumentList '/c','python scripts/enrich/run.py web --workers 128 >> scripts/enrich/out/web-v2.log 2>&1 && python scripts/enrich/run.py summarize >> scripts/enrich/out/web-v2.log 2>&1 && python scripts/enrich/run.py coverage >> scripts/enrich/out/web-v2.log 2>&1'
```

A hard kill can lose the few sites in flight. They have no `fetch_log` row, so the next run just redoes them. `summarize` can run while `web` runs: its write lock lasts ~30 s, and web's sqlite waits up to 60 s. Never run two `web` processes.

### Faster still, if wanted (not done)

- Schedule around valves: today, with the remaining work all on throttled ranges, most workers wait behind one /24. A scheduler that resolves hosts up front and interleaves ranges would keep the unthrottled ones busy. That only matters when the queue is mixed.
- Move `parse_page` to processes if a bigger machine makes the GIL the limit again.
- Skip subpages for sites whose home page already has a full JSON-LD menu, to cut requests per site.
- Do **not** lower `GAP` below 1 s for venue hosts, raise the valve limits, ignore robots.txt, or fetch platforms. Those are Robert's rules (below).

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

1. Let the retry pass finish (slow by design, see above). `summarize` and `coverage` then run automatically; refresh the figures in `out/report-2026-12-03.md` if they moved.
2. Review `out/closed_candidates.csv` with Robert: 177 strong candidates (Dec 3), each with the quoted sentence or signal. Nothing gets re-tiered without his OK.
3. Spot-check covers by eye (some will be logos or banners), then mock Ledger place cards with real covers and descriptions from the summary, in the app's web preview (`pinky-demo` config in the main checkout's `.claude/launch.json`, port 8097, `EXPO_PUBLIC_MOCK=1`). Show Robert before building.
4. With his OK, apply `20261203000070_poi_details.sql` and run `upload_details.py` (`estimate` → `secret` → `upload` → disarm).
5. Covers: decide hosting. Hotlinking the venue's own URL is the simplest. Copying to Supabase Storage needs the free-tier size checked first (the DB is limited to 500 MB).
6. Re-run monthly with `--refresh-days 30`.

## Related memory and docs

- `docs/PLACE_DATA.md`: the October data plan (Foursquare details, OSM hours, Apple's place card).
- Auto-memory: `pinky-directory.md` (tiers, enrichment history) and `pinky-beli-import.md`.
