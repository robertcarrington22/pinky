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

export → opendata → wikidata → commons → osm → web → summarize → coverage → qa. `all` runs them in order. **Every stage is resumable.** `fetch_log` records every unit of work, re-running skips finished work, and `--refresh-days D` redoes older rows. Ctrl-C finishes the work in hand. Export, opendata, wikidata, commons and osm finished on the night of Dec 2; the full web pass finished at 16:04 Dec 3. A web **retry pass** for 429'd sites is running, and `summarize` and `coverage` follow it.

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

## Place photos (`photos.py`, Dec 3)

Robert wants place cards with good, clean photos of the room and of the food and drink. The mockup is the Design canvas https://claude.ai/artifact/TC4ejzqqCVcKuYWfDuUjEQ, card "1 · Cover + their photos". `photos.py` judges every image the site's pages listed, using only what the pages say: the file name, the alt text, the heading above the image (≤ 6 words) and sizes in the URL or markup. **It never fetches an image just to judge it.**

Robert's review of the first pass (Dec 3, Via Carota): *"think about photos, bar materials is bad algo. dont guess at picture descriptions."* The rules below follow it. `photos_test.py` (`test_via_carota_as_robert_picked`) holds his kept and thrown-out lists.

- **Rejected:** logos (kept apart as cover fallbacks, below), menus ("MENU", "Artboard"), screenshots, awards ("jamesbeard"), platform badges, AI images ("ChatGPT-Image"), SVG, GIF and ICO files, PNGs unless named as food, drink or the room, anything under 500 px on the short side or wider than 2.4:1 when the size is known, and people (chef, team, portraits, "profile picture", "girl drinking wine", "hands grabbing food"). Faces are personal data. **Platform-hosted images** (an Instagram feed widget's `cdninstagram.com`/`fbcdn.net` files, Google Maps photos) are never picked and are in `NO_FETCH`. Instagram's file names re-uploaded to a venue's site count as phone snaps.
- **Restaurants, bars and cafes: plated food, drinks or the room only.** Ingredients, prep, tools and materials are out (`PREP`: barware, glassware, utensils, tools, prep, shucking, raw, whole fish, on ice, butcher, produce, ingredients, pantry, glossary, process, dough; cans and tins in file names), also inside styled names (`15_I_FavaShucking`, `1_9_AFWAC_Cheese_Glossary`). Food must name a **dish or a cooking method** in the file name or alt (`DISH`, `METHOD`): "Tomatoes", "Anchovies", "Pickles", "Scallops" alone are out; "PotatoesAndAnchovies" stays because its alt says "roasted". Mousse, rillette and granita are not dishes on purpose (Robert dropped them). Phone snaps are never food or drink (a snap of the room is fine). The venue's own name is not a dish ("PuyaTaco_About"). **If the words can't tell, the photo is left out.** Shops are different: their products, no prep rule.
- **Captions: none we write.** `caption` is the venue's own label for that exact photo (a `<figcaption>`, or a caption block inside the same `<figure>` holding just that one photo; photo credits like "Photo by …" are dropped), else empty. Each summary photo carries `alt: "Photo from <host>"`. The file name and alt still decide the role and spot duplicates (an internal `label`), but are never shown. Pages parsed before Dec 3 evening have no `figcaption` yet, so nearly every caption is empty today.
- **Roles:** room / food / drink / product, from keyword lists. A styled professional file name (`7_A_FriedArtichokes_v9-183.jpg`) outvotes the alt text, which is often wrong ("food prep platter" on barware). The page an image sits on doesn't count, because about and events pages are mostly people and logos.
- **Ranking:** styled shots first, bigger first. Duplicates are dropped by file name and by label.
- **Summary fields:** `site_image` (the best room photo, else the best food or drink photo; a shop's product before food), `photo_strip` (**at most 5**, never padded: 3 to 5 good photos beat 8 mixed ones; 2 slots held for good drink shots; a shop's are products), `logos`, `theme_color` and `cover`. Museums, venues and parks get a room cover only, never their café's food. Each photo carries url, role, caption, caption_from, alt, page and credit (the site's host).
- **Logos as a cover fallback** (Robert, Dec 3: "logos could be cover photos"): the venue's own logo is never in the strip but is kept as `logos`, best first (og:image, the venue's name or initials in the file name), one per kind: `art` (a big, opaque JPG/WebP: shown full-bleed like a photo, mockup 1a) or `badge` (SVG, transparent, small or strip-shaped: centered on a tint of `theme_color`, never cropped, 1b). Size and transparency come from bytes already in the raw store; nothing is fetched. `theme_color` is the site's `<meta name="theme-color">` (or `msapplication-TileColor`). A platform's or award's logo ("yelp-logo", "jamesbeard_logo") is not the venue's.
- **Cover order** is `COVER_ORDER` in `summarize.py`, the only place to change it: `site_photo`, `logo_art`, `commons`, `logo_badge`. **Robert hasn't decided** whether logo art goes before or after the Commons photo.
- **Web stage:** the stored cover is the picker's choice, not og:image. It makes at most 3 tries and skips thumbnails and banners using the size read from the bytes (`image_size`). Images record the heading above them (`near`), the srcset width taken (`sw`) and, from Dec 3 evening, their `figcaption`.
- **Coverage on Dec 3 data (working sites, after Robert's rules):** a photo cover on 34% of restaurants (11% room, 22% food), 42% of coffee shops and 35% of bars; with a logo as the fallback, 68%, 71% and 70%. A strip of 3 or more on 14% of restaurants, 19% of coffee shops and 7% of bars. (Before the rules: 41% / 48% / 41% covers.) Styled file names are rare (well under 1% of sites). Alt text and plain file names do most of the work.
- **Propose to Robert (needs his yes): a pixel check.** File names and alt text can't tell a plated dish from prep: "ChocolateMousse" can be a mixing bowl, "Scallops" raw on ice, and alts are often wrong ("iced tea with lemon" on a red cocktail). That is the main reason to look at pixels. A check would read each candidate image once (one fetch per photo, same politeness rules; the raw store holds only the one cover per site) and tell plated vs raw/prep, blur, clutter, faces (drop), flat graphics, and a logo's dominant colour for the badge tint. The scripts are stdlib only, so it also means adding an image library (Pillow) or a vision model. Nothing pixel-level runs until he says yes.
- `poi_details` has no photo columns yet; adding them is a new migration and needs his yes.

## Card data gates (`summarize.py`, Dec 3 card audit)

Robert: places with thin or bad data never show made-up or poor data, but "one small addition to the card makes a huge difference", so the site test is lenient.
- `site_trust()` → `website_trust {ok, chain, shared, why, drop}`. The whole site is dropped (no `website`, nothing from it) only when it doesn't load, is parked/platform/directory (`NOT_VENUE`)/login page, lands on a 404, is hijacked (`SPAM`), or is plainly another business (name not in title, site name, domain or page text AND none of the place's phones on the page). Weak spots drop one piece (`drop`): error/placeholder text or a chain (5+ spots on one host) → no quote; another city or state → no quote, hours or phone; a site shared by 2+ spots → no site hours or phone. Site-builder subdomains (`BUILDER`) are one venue each.
- `quote`: trusted site only, never Wikidata; 40–300 chars cut at a sentence end; no ordering/SEO boilerplate (`BOILER`).
- `hours`: only if `hours_ok()` (7 days, ≤3 spans, no repeats or overlaps, open != close); else none, never "Hours unknown". hours.py now splits "Mo 11:00-23:00, Tu …" (Via Carota's 7 Monday spans).
- `phone`: venue site, directory or OSM; never DOHMH (can be an owner's cell). `liquor`: only a positive SLA match (no inferred "none").
- `facts` ("Good to know"): sentences with a source; SLA, Dining Out, "Here since", LPC building/district (architect cleaned), price. The health inspection comes last with `small_print: true` (plus grade, month, credit "NYC Health"): Robert moved it out of Good to know into the card's small print, beside the sources.
- City facts live in `CITY` (summarize.py), listed in docs/DESIGN.md "Beyond New York".
- Tier 3 on Dec 3 data: 99% list a site, 50% load, 90% of those used (45% of all); of used sites 34% site photo, 36% quote, 26% hours, 11% booking, 44% menu. Facts on 42% of tier 3. Scratch tools: measure_gates.py, trygates.py.

## Card QA (`card_qa.py`, stage `qa`, Dec 3)

Robert: "an agent to ensure that cards look presentable … wed much rather have less or no data than shitty data that adds no value." Two parts:
- **`python run.py qa`** (after summarize) turns each summary into exactly what the card shows, after remove-only checks: text (mojibake, markup, template text, emoji, shouting, mid-sentence, doubled punctuation or words), quote (SEO and review language, contact details, says only name/kind/city, same words on 3+ sites), phone (not a real number, toll-free for one place, on 4+ places), hours (24/7 from a website, an opening under 45 minutes, an am/pm slip), images (not https, SVG, stock: the same image on 3+ businesses' sites, a strip under 3; a chain's food photos shared by its branches stay, per Robert Dec 3, but its shared room photos go), links (home page as menu, duplicates), Good to know (over 130 characters, a modern building "in a historic district"). It never adds, rewrites or loosens a gate. Writes `place_card`, `out/cards.jsonl` and `out/card_qa.md` (per-section survival and every removal by rule with examples). Tests: `python -m unittest card_qa_test`.
- **The `card-qa` agent** (`.claude/agents/card-qa.md`) runs it, audits each rule's removals (keep a rule only if 9 in 10 sampled removals are truly bad), reviews a 40-card sample (`python card_qa.py --sample 40`) against the stored sources and the photos, then adds remove-only rules with tests, reports gate bugs, and lists design questions for Robert.
- **First full run, and what it taught.** It ran on all 46,096 tier-3 places, using today's gates in memory. Several rules were removing good data and were fixed:
  - Out-of-city area codes (10,076 phones removed): the directory covers New Jersey and Long Island, so the rule was deleted.
  - Images matched by bare file name ("logo.png", "slideshow_2.jpg"): now matched by host and path.
  - Venue names styled in lowercase ("moonbowls is…") counted as mid-sentence.
  - "St.," counted as doubled punctuation, and "Lee Lee's" and "pom pom" as repeated words.
  - "™️" counted as an emoji.
  - 23:59 closings counted as not 24 hours.
  - A WordPress `?page_id=` menu counted as the home page.
  - Wikidata Instagram handles were refused.
  - Landmark facts over 90 characters were cut.
- **Gate bugs it surfaced, for summarize's `site_trust`** (not patched by QA):
  - a domain for sale passed as the venue's site ("Own dailysoup.com today");
  - another business's site was accepted: Rare Candy Co. got Rare The Steakhouse's site, and Mormando's got a martial-arts school's;
  - directory or CMS pages were used as venue sites (healthgrades, ecatholic, a Wikipedia wordmark as cover);
  - BentoBox's own marketing line and a "security check" page were taken as quotes.

  QA removes most of these by their symptoms, but the gate should catch them.
- About 10k tier-3 places are outside the five boroughs (NJ, Long Island, Westchester). Whether the directory should keep them is a question for Robert.

## Mission widened (Robert via Pinky Project, Dec 3)

"Get as much data as it can possibly get about each place … never be satisfied … think about alternate sources." Unlocks: the pixel check (one fetch per candidate photo, Pillow or a vision model), new dependencies, deeper crawls (sitemaps, menu/about pages), new sources, re-runs. Legal lines unchanged (rules below). Candidates: Overture and FSQ OS Places, Mapillary (CC-BY-SA storefronts), Commons geosearch, Wayback availability/CDX for dead sites (mark archived + date), Common Crawl, more Open Data (DCWP, PLUTO year built, SLA license dates), Wikidata facts, menus with prices ("Mains about $25–40"), booking widget links. Decided: score = average of a person's scored visits (app); keep `COVER_ORDER`.
- **Pending request: Michelin** `michelin {award: 3_stars|2_stars|1_star|bib_gourmand, guide_year, url, source}` from guide.michelin.com's current NYC lists, only if robots.txt allows, 1 req/s, matched by name + address/phone, link only. Not started: check robots.txt first and tell Pinky Project if it disallows.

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
3. **Place photos** (Robert, Dec 3): `photos.py` picks a room cover, a strip of at most 5 plated food and drink photos, and logos as a cover fallback (see "Place photos" above). Next: ask Robert about the **pixel check** (the main way to tell plated dishes from prep) and the logo-vs-Commons cover order; spot-check 50 cards by eye against the mockup (Design canvas TC4ejzqqCVcKuYWfDuUjEQ, card "1 · Cover + their photos"). A re-parse of stored pages from the raw store (no new requests) would give every site `near`, `sw` and `figcaption`; it isn't written yet.
4. Mock Ledger place cards with real covers, photo strips and descriptions from the summary, in the app's web preview (`pinky-demo` config in the main checkout's `.claude/launch.json`, port 8097, `EXPO_PUBLIC_MOCK=1`). Show Robert before building.
5. With his OK, apply `20261203000070_poi_details.sql` and run `upload_details.py` (`estimate` → `secret` → `upload` → disarm).
6. Photos: decide hosting, and add photo columns to `poi_details` (a new migration; needs his yes). Hotlinking the venue's own URL is the simplest. Copying to Supabase Storage needs the free-tier size checked first (the DB is limited to 500 MB).
7. Re-run monthly with `--refresh-days 30`.

## Related memory and docs

- `docs/PLACE_DATA.md`: the October data plan (Foursquare details, OSM hours, Apple's place card).
- Auto-memory: `pinky-directory.md` (tiers, enrichment history) and `pinky-beli-import.md`.
