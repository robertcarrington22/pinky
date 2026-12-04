"""Stage `commons`: freely licensed photos from Wikimedia Commons.

1. P18: the image of each matched Wikidata item (rank 0 for that place).
2. Geosearch: files geotagged near notable parks, museums, views and landmarks (tier 3 first;
   150 m, parks 300 m), kept only when the file's title shares a distinctive word with the
   place's name ("Prospect Park Boathouse.jpg" for Prospect Park, not a random street photo).
3. imageinfo for every file, 50 at a time: an 800 px thumbnail URL, author, credit, license short
   name and URL from extmetadata. Only free licenses (CC0, public domain, CC BY, CC BY-SA) are kept;
   maps, logos and SVGs are dropped.

Polite: 2 workers at most, maxlag=5, our User-Agent. Attribution is stored with every file.
"""

from __future__ import annotations

import html
import re
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

from core import (GENERIC, STOP, HttpError, Progress, Run, connect, done_keys, fold, get_json, haversine, jdump,
                  log, mark, now_iso)

API = "https://commons.wikimedia.org/w/api.php"
FREE = re.compile(r"^(cc0|cc[- ]by(-sa)?([- ]\d\.\d)?.*|public domain|pd.*|attribution.*|no restrictions)$", re.I)
SKIP_FILE = re.compile(r"(\bmap\b|locator|logo|\.svg$|\.pdf$|\.tif+$|\.webm$|\.ogv$|\.djvu$|diagram|plan\b|seal of|flag of)", re.I)


def api(params: dict) -> dict:
    q = urllib.parse.urlencode(dict(params, format="json", maxlag=5))
    return get_json(f"{API}?{q}", timeout=40, retries=3, backoff=5)


def strip_html(s: str | None) -> str | None:
    if not s:
        return None
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(re.sub(r"\s+", " ", s)).strip()
    return s[:300] or None


def imageinfo(db, titles: list[str]) -> int:
    n = 0
    for i in range(0, len(titles), 50):
        if STOP.is_set():
            break
        batch = titles[i:i + 50]
        d = api({"action": "query", "prop": "imageinfo", "iiprop": "url|size|extmetadata|mime", "iiurlwidth": 800,
                 "titles": "|".join(batch)})
        time.sleep(0.3)
        pages = d.get("query", {}).get("pages", {})
        norm = {x["to"]: x["from"] for x in d.get("query", {}).get("normalized", [])}
        db.execute("begin immediate")
        seen = set()
        for pg in pages.values():
            title = norm.get(pg.get("title"), pg.get("title"))
            seen.add(title)
            ii = (pg.get("imageinfo") or [None])[0]
            if not ii or not (ii.get("mime") or "").startswith("image/") or SKIP_FILE.search(title or ""):
                db.execute("insert or replace into commons_files(file_title, fetched_at) values (?,?)", (title, now_iso()))
                mark(db, "commons_info", title, "skipped")
                continue
            em = ii.get("extmetadata", {})
            val = lambda k: (em.get(k) or {}).get("value")  # noqa: E731
            lic = strip_html(val("LicenseShortName"))
            free = bool(lic and FREE.match(lic.strip())) or (val("Copyrighted") == "False")
            author = strip_html(val("Artist"))
            credit = f"{author or 'Unknown author'} / Wikimedia Commons, {lic}" if lic else None
            lat = val("GPSLatitude")
            lng = val("GPSLongitude")
            db.execute("insert or replace into commons_files values (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (
                title, ii.get("thumburl") if free else None, ii.get("url") if free else None, ii.get("width"), ii.get("height"),
                author, credit, lic if free else None, val("LicenseUrl"), ii.get("descriptionurl"),
                float(lat) if lat else None, float(lng) if lng else None,
                jdump({"license": lic, "free": free, "usage_terms": strip_html(val("UsageTerms")),
                       "attribution_required": val("AttributionRequired"), "description": strip_html(val("ImageDescription")),
                       "date": strip_html(val("DateTimeOriginal"))}), now_iso()))
            mark(db, "commons_info", title, "ok" if free else "nonfree")
            n += 1
        for t in batch:
            if t not in seen:
                mark(db, "commons_info", t, "missing")
        db.execute("commit")
    return n


def geo_candidates(p: tuple) -> tuple[str, list[tuple[str, float, int]] | None, str | None]:
    pid, name, cat, lat, lng = p
    if STOP.is_set():
        return pid, None, "stopped"
    radius = 300 if cat == "park" else 150
    try:
        d = api({"action": "query", "list": "geosearch", "gscoord": f"{lat}|{lng}", "gsradius": radius,
                 "gsnamespace": 6, "gslimit": 30})
    except (HttpError, OSError) as e:
        return pid, None, repr(e)
    finally:
        time.sleep(0.25)
    words = {w for w in fold(name).split() if len(w) >= 4 and w not in GENERIC}
    if not words:
        words = {w for w in fold(name).split() if len(w) >= 4}
    out = []
    for g in d.get("query", {}).get("geosearch", []):
        title = g["title"]
        if SKIP_FILE.search(title):
            continue
        tw = set(fold(title.removeprefix("File:").rsplit(".", 1)[0]).split())
        hit = len(words & tw)
        # two-word names need both ("Tamarind Tribeca" is not "Tribeca Manhattan July 2022.jpg")
        if words and hit >= (len(words) if len(words) <= 2 else (len(words) + 1) // 2):
            out.append((title, g.get("dist", 0), hit))
    out.sort(key=lambda x: (-x[2], x[1]))
    return pid, out[:3], None


def run(args) -> None:
    db = connect()
    with Run(db, "commons", {"limit": args.limit, "tier": args.tier, "refresh_days": args.refresh_days}) as run_:
        # 1. P18 images of matched items.
        rows = db.execute("""select m.place_id, e.image from matches m join wd_entities e on e.qid = m.source_id
                             where m.source='wikidata' and e.image is not null""").fetchall()
        db.execute("begin immediate")
        db.execute("delete from commons_place where via='p18'")
        for pid, img in rows:
            db.execute("insert or replace into commons_place values (?,?,?,?,?)", (pid, "File:" + img, "p18", 0, 0))
        db.execute("commit")
        log(f"[commons] {len(rows)} places with a Wikidata image (P18)")

        # 2. Geosearch near notable places.
        tiers = [args.tier] if args.tier else [3, 2]
        cand = []
        for t in tiers:
            # Tier 3: every park, museum and view, plus anything landmarked or on Wikidata. Tier 2
            # (11k small parks, galleries, dog runs; ~3 h more): only landmarked or Wikidata places.
            cats = "category in ('park','museum','view') or " if t == 3 else ""
            cand += db.execute(f"""select id, name, category, lat, lng from places p where tier=? and ({cats}
                                  exists (select 1 from matches m where m.place_id=p.id and m.source in ('lpc_landmark','scenic','wikidata')))
                                  order by category, id""", (t,)).fetchall()
        done = done_keys(db, "commons_geo", args.refresh_days)
        cand = [c for c in cand if c[0] not in done]
        if args.limit:
            cand = cand[: args.limit]
        prog = Progress("commons geosearch", len(cand), every=30)
        with ThreadPoolExecutor(2) as ex:
            for pid, files, err in ex.map(geo_candidates, cand):
                if err == "stopped":
                    continue
                if files is None:
                    mark(db, "commons_geo", pid, "error", err)
                    prog.tick(errors=1)
                    continue
                db.execute("begin immediate")
                db.execute("delete from commons_place where place_id=? and via='geo'", (pid,))
                for rank, (title, dist, _) in enumerate(files, start=1):
                    db.execute("insert or replace into commons_place values (?,?,?,?,?)", (pid, title, "geo", dist, rank))
                mark(db, "commons_geo", pid, "ok")
                db.execute("commit")
                prog.tick(found=1 if files else 0)
        prog.report(final=True)
        if STOP.is_set():
            return

        # 3. imageinfo for every file not yet described.
        want = [t for (t,) in db.execute("select distinct file_title from commons_place")]
        doneinfo = done_keys(db, "commons_info", args.refresh_days)
        todo = [t for t in want if t not in doneinfo]
        log(f"[commons] imageinfo for {len(todo)} files")
        n = imageinfo(db, todo)
        free = db.execute("select count(*) from commons_files where license is not null").fetchone()[0]
        run_.note = f"{len(want)} files linked, {n} described now, {free} free-licensed in total"
