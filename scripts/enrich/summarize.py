"""Stages `summarize` and `coverage`.

summarize: one row per place in place_summary, the best value of each field across sources and
the source it came from, exported to out/place_summary.csv and out/place_summary.jsonl. Also
out/closed_candidates.csv: places that look closed or dead (for private.retier_pois() later).

coverage: the share of places with each summary field, overall, by tier and by category
(only places some stage has looked at, unless --all-places).
"""

from __future__ import annotations

import csv
import io
import json
import re
import sqlite3
import zlib
from collections import Counter, defaultdict

from core import OUT, STOP, Progress, Run, connect, fold, host_of, jdump, log, now_iso
from hours import parse_ld, parse_osm
from photos import _key, basename, image_info, judge, logo_kind, pick, site_pages, theme_color
from web import CLOSED_TEXT, NO_FETCH, RAW_DB

FIELDS = ["photo", "site_image", "cover", "photo_strip", "logos", "theme_color", "blurb", "opened_year", "built_year", "hours", "price_range", "cuisine",
          "booking_url", "menu_url", "order_url", "phone", "email", "instagram", "tiktok", "health_grade",
          "liquor", "outdoor_seating", "landmark", "wikipedia_url", "wikidata_id", "website_status",
          "wheelchair", "diet", "gift_url", "events_url", "park"]
BOOK_ORDER = ["resy", "opentable", "tock", "sevenrooms", "yelp", "tablein", "resos", "bookenda", "dojo"]
ORDER_ORDER = ["toast", "chownow", "owner", "square", "clover", "slice", "menufy", "popmenu", "bentobox",
               "beyondmenu", "seamless", "grubhub", "ubereats", "doordash", "caviar"]
STATUS = {"ok": "ok", "dead": "dead", "parked": "parked", "empty": "ok", "redirected": "redirected",
          "broken_link": "broken_link", "server_error": "unreachable",
          "redirected_platform": "redirected", "platform": "platform", "blocked": "blocked", "timeout": "unreachable",
          "error": "unreachable", "robots_disallowed": "blocked", "robots_5xx": "unreachable",
          "rate_limited": "unreachable",
          "isp_blocked": "unsafe"}


# The card's cover, first that exists wins. Robert (Dec 3) hasn't decided whether the venue's logo
# art goes before or after the Commons photo: change it here, nowhere else.
#   site_photo  the venue's best room photo, else food, else drink (photos.py; a shop: product
#               before food; a museum, venue or park: room only)
#   logo_art    a full-width, opaque logo graphic: shown full-bleed like a photo (mockup 1a)
#   commons     the licensed Wikimedia Commons photo
#   logo_badge  a small or transparent logo: centered on a tint of theme_color, never cropped (1b)
COVER_ORDER = ("site_photo", "logo_art", "commons", "logo_badge")


def site_logos(found: list[dict], ex: dict, web: dict, raw) -> dict[str, dict]:
    """The venue's best logo of each kind ("art", "badge"). Size and transparency come from bytes we
    already hold (the cover web.py stored, often og:image, which is often the logo); nothing is fetched."""
    cands = [dict(c) for c in found[:6]]
    cov = (ex.get("cover") or {}).get("url")
    if cov and judge({"src": cov})["role"] == "logo" and not any(_key(c["src"]) == _key(cov) for c in cands):
        ext = basename(cov)[1]
        cands.append({"src": cov, "kind": logo_kind(ext), "ext": ext, "w": None, "h": None, "alpha": None,
                      "page": web.get("final_url") or web["url"], "from_og": True, "score": 1.0})
    if raw is not None and cands:
        bodies = {_key(u): b for u, b in raw.execute("select url, body from raw where site=? and kind='cover'", (web["url"],))}
        for c in cands:
            b = bodies.get(_key(c["src"]))
            if b:
                w, h, alpha = image_info(zlib.decompressobj().decompress(b, 400_000))
                c.update(w=w or c["w"], h=h or c["h"], alpha=alpha, sized_from="bytes")
                c["kind"] = logo_kind(c["ext"], c["w"], c["h"], alpha)
    best: dict[str, dict] = {}
    for c in sorted(cands, key=lambda c: -c["score"]):
        best.setdefault(c["kind"], c)
    return best


def site_theme_color(ex: dict, web: dict, raw) -> str | None:
    """<meta name="theme-color">: the badge's tint until a pixel read is approved. From the parsed
    page (web runs after Dec 3) or the stored home page."""
    c = (ex.get("meta") or {}).get("theme-color")
    if c:
        return theme_color(f'<meta name="theme-color" content="{c}">'.encode())
    if raw is not None:
        r = raw.execute("select body from raw where site=? and kind='home' limit 1", (web["url"],)).fetchone()
        if r:
            return theme_color(zlib.decompressobj().decompress(r[0], 300_000))
    return None


def first(*vals):
    for v in vals:
        if v not in (None, "", [], {}):
            return v
    return None


def as_str(v) -> str | None:
    if v is None:
        return None
    if isinstance(v, list):
        v = ", ".join(as_str(x) or "" for x in v if x)
    if isinstance(v, dict):
        v = v.get("url") or v.get("@id") or v.get("name")
    v = str(v).strip() if v is not None else None
    return v or None


def phone10(v) -> str | None:
    d = re.sub(r"\D", "", str(v or ""))
    if len(d) == 11 and d.startswith("1"):
        d = d[1:]
    return d if len(d) == 10 and d[0] not in "01" else None


def year_of(v) -> int | None:
    m = re.search(r"\b(1[5-9]\d\d|20[0-2]\d)\b", str(v or ""))
    return int(m.group(1)) if m else None


def ld_image(v) -> str | None:
    if isinstance(v, list):
        v = v[0] if v else None
    if isinstance(v, dict):
        v = v.get("url") or v.get("contentUrl")
    return v if isinstance(v, str) and v.startswith("http") else None


def load_matches(db) -> dict[str, dict[str, list]]:
    m: dict[str, dict[str, list]] = defaultdict(lambda: defaultdict(list))
    for pid, src, sid, score, d in db.execute("select place_id, source, source_id, score, distance_m from matches order by score desc"):
        m[pid][src].append((sid, score, d))
    return m


MENU_HOSTS = re.compile(r"(popmenu|getbento|bentobox|toasttab|squarespace|wixstatic|wix|weebly|godaddysites|square\.site|"
                        r"spoton|clover|menufy|beyondmenu|singleplatform|cloudfront|amazonaws|googleusercontent|"
                        r"filesusr|ctfassets|shopify|webflow|imgix|dropbox|issuu|canva|menu)", re.I)


def menu_ok(url: str, web: dict | None, name: str) -> bool:
    """A linked menu counts when it is on the place's own site, a menu or site-builder host, or a
    host that carries the place's name: not a sister venue's site (Veselka linked a bar's menu)."""
    h = host_of(url)
    site = host_of((web or {}).get("final_url") or (web or {}).get("url") or "")
    if site and (h == site or h.endswith("." + site) or site.endswith("." + h)):
        return True
    if MENU_HOSTS.search(h):
        return True
    words = [w for w in fold(name).split() if len(w) >= 4]
    flat = h.replace("-", "").replace(".", "")
    return any(w in flat for w in words)


def summarize_place(db, p: dict, mt: dict[str, list], web: dict | None, commons: list, raw=None) -> dict:
    s: dict = {"place_id": p["id"], "name": p["name"], "category": p["category"], "kind": p["kind"], "tier": p["tier"]}
    src: dict[str, str] = {}

    def put(field, value, source):
        if value not in (None, "", [], {}) and field not in s:
            s[field] = value
            src[field] = source

    # ---- the raw pieces
    dohmh = sla = []
    d = db.execute("select * from od_dohmh where camis=?", (mt["dohmh"][0][0],)).fetchone() if mt.get("dohmh") else None
    if mt.get("sla"):
        sla = [db.execute("select liquor, class, description, name from od_sla where license_id=?", (sid,)).fetchone() for sid, *_ in mt["sla"]]
    dining = bool(mt.get("dining_out"))
    osm = None
    if mt.get("osm"):
        r = db.execute("select tags from osm_elements where osm_id=?", (mt["osm"][0][0],)).fetchone()
        osm = json.loads(r[0]) if r else None
    wd = None
    if mt.get("wikidata"):
        r = db.execute("select qid, label, description, inception, image, website, instagram, heritage, architect, awards, enwiki, ids, json "
                       "from wd_entities where qid=?", (mt["wikidata"][0][0],)).fetchone()
        if r:
            wd = dict(zip(["qid", "label", "description", "inception", "image", "website", "instagram", "heritage", "architect",
                           "awards", "enwiki", "ids", "json"], r))
    wp = None
    if wd and wd["enwiki"]:
        r = db.execute("select extract, url, license, thumbnail from wp_summary where title=?", (wd["enwiki"],)).fetchone()
        wp = dict(zip(["extract", "url", "license", "thumbnail"], r)) if r else None
    ex = json.loads(web["extract"]) if web and web.get("extract") else {}
    ld = ex.get("jsonld") or {}
    sub = ex.get("subpages") or {}
    links = ex.get("links") or {}
    og = ex.get("og") or {}

    # ---- photo (licensed only) and the site's own image (unlicensed: for reference)
    for c in commons:
        put("photo", {"url": c["thumb_url"], "credit": c["credit"], "license": c["license"], "license_url": c["license_url"],
                      "file": c["file_title"], "page": c["desc_url"]}, f"commons:{c['via']}")
    # The venue's own photos (Robert, Dec 3: good, clean photos of the room and of the food and
    # drink), judged by photos.py from what the pages say, never by fetching: site_image is the
    # best room photo, else the best food (or drink) photo; photo_strip up to 5 food and drink
    # photos (a shop: products). Only a working site's own pages count. Credit the site.
    # No guessed captions (Robert, Dec 3): caption is the venue's own figcaption or None, and
    # alt is always "Photo from <host>".
    if ex and web.get("site_status") in ("ok", "empty"):
        site = web.get("final_url") or web["url"]
        ph = pick(site_pages(ex, site), p["name"], p["category"] == "shop")
        if p["category"] not in ("food", "bar", "coffee", "shop"):
            # A museum, venue or park: its room or grounds only, never its café's food.
            ph["cover"] = ph["cover"] if ph["cover"] and ph["cover"]["role"] == "room" else None
            ph["strip"] = []
        credit = host_of(site).removeprefix("www.")
        item = lambda j: {"url": j["src"], "role": j["role"], "caption": j["caption"], "caption_from": j["caption_from"],
                          "alt": f"Photo from {credit}", "page": j["page"], "credit": credit}
        if ph["cover"]:
            put("site_image", item(ph["cover"]), f"web:{ph['cover']['role']}")
        if ph["strip"]:
            put("photo_strip", [item(j) for j in ph["strip"]], "web")
        # The venue's logo (Robert, Dec 3: "logos could be cover photos"): never in the strip.
        lg = site_logos(ph["logos"], ex, web, raw)
        if lg:
            put("theme_color", site_theme_color(ex, web, raw), "web")
            put("logos", [{"url": c["src"], "role": f"logo_{k}", "kind": k, "w": c["w"], "h": c["h"], "alpha": c["alpha"],
                           "theme_color": s.get("theme_color"), "page": c["page"], "from_og": c["from_og"], "credit": credit}
                          for k, c in sorted(lg.items())], "web")
    cands = {"site_photo": (s.get("site_image"), src.get("site_image")),
             "logo_art": (next((x for x in s.get("logos", []) if x["kind"] == "art"), None), "web:logo"),
             "logo_badge": (next((x for x in s.get("logos", []) if x["kind"] == "badge"), None), "web:logo"),
             "commons": ({"url": s["photo"]["url"], "role": "commons", "caption": None, "page": s["photo"]["page"],
                          "credit": s["photo"]["credit"], "license": s["photo"]["license"]} if s.get("photo") else None,
                         src.get("photo"))}
    for k in COVER_ORDER:
        if cands[k][0]:
            put("cover", cands[k][0], cands[k][1])
            break

    # ---- blurb candidates (sources to rewrite in our own words; never shown raw)
    blurbs = []
    if wp and wp.get("extract"):
        blurbs.append({"text": wp["extract"][:1200], "source": "wikipedia", "license": wp["license"], "url": wp["url"]})
    if wd and wd.get("description"):
        blurbs.append({"text": wd["description"], "source": "wikidata", "license": "CC0"})
    for t, sname in ((as_str(ld.get("description")), "web:jsonld"), (og.get("og:description"), "web:og"),
                     ((ex.get("meta") or {}).get("description"), "web:meta")):
        if t and len(t) >= 25 and not any(b["text"] == t for b in blurbs):
            blurbs.append({"text": t[:600], "source": sname, "license": "the business's own words"})
    if osm and osm.get("description"):
        blurbs.append({"text": osm["description"][:400], "source": "osm", "license": "ODbL"})
    put("blurb", blurbs, "multi")

    # ---- opened year (not the building's)
    since = [x["year"] for x in (ex.get("since") or []) + (sub.get("about", {}).get("since") or [])]
    wd_year = year_of(wd["inception"]) if wd else None
    put("opened_year", wd_year, "wikidata")
    put("opened_year", year_of(ld.get("foundingDate")), "web:jsonld")
    if since:
        put("opened_year", Counter(since).most_common(1)[0][0] if len(set(since)) > 1 else since[0], "web:text")
    put("opened_year", year_of(osm.get("start_date")) if osm else None, "osm")
    if mt.get("lpc_building"):
        b = db.execute("select date_built, architect, hist_dist, landmark, style from od_lpc_buildings where id=?", (mt["lpc_building"][0][0],)).fetchone()
    else:
        b = None
    if b:
        put("built_year", year_of(b[0]), "lpc")

    # ---- hours: the place's own site first (fresher), then OSM
    h = parse_ld(ld) or parse_ld(sub.get("about", {}).get("jsonld")) or parse_ld(sub.get("menu", {}).get("jsonld"))
    put("hours", h, "web:jsonld")
    put("hours", parse_osm(osm.get("opening_hours")) if osm else None, "osm")

    # ---- price, cuisine
    pr = as_str(ld.get("priceRange"))
    put("price_range", pr[:20] if pr and len(pr) <= 20 else None, "web:jsonld")
    put("cuisine", as_str(ld.get("servesCuisine")), "web:jsonld")
    if osm and osm.get("cuisine"):
        put("cuisine", osm["cuisine"].replace("_", " ").replace(";", ", "), "osm")
    if d and d[7] and d[7] not in ("Other", "Not Listed/Not Applicable"):
        put("cuisine", d[7], "dohmh")

    # ---- booking, menu, ordering
    books = list(links.get("booking") or [])
    for spg in sub.values():
        books += (spg.get("links") or {}).get("booking") or []
    books.sort(key=lambda x: BOOK_ORDER.index(x["provider"]) if x["provider"] in BOOK_ORDER else 99)
    if books:
        put("booking_url", {"url": books[0]["url"], "provider": books[0]["provider"]}, "web")
    if wd:
        ids = json.loads(wd["ids"] or "{}")
        if ids.get("resy"):
            put("booking_url", {"url": None, "provider": "resy", "id": ids["resy"][0]}, "wikidata")
        elif ids.get("opentable"):
            put("booking_url", {"url": None, "provider": "opentable", "id": ids["opentable"][0]}, "wikidata")
    eats = p["category"] in ("food", "coffee", "bar", "music")  # a park's "food" page is not its menu
    menu_ld = as_str(ld.get("hasMenu")) or as_str(ld.get("menu")) if eats else None
    put("menu_url", menu_ld if menu_ld and menu_ld.startswith("http") else None, "web:jsonld")
    if eats and sub.get("menu", {}).get("url"):
        put("menu_url", sub["menu"]["url"], "web:page")
    put("menu_url", first(*[u for u in (links.get("menu_pdf") or []) + (links.get("menu") or []) if eats and menu_ok(u, web, p["name"])]), "web:link")
    orders = sorted(links.get("order") or [], key=lambda x: ORDER_ORDER.index(x["provider"]) if x["provider"] in ORDER_ORDER else 99)
    if orders:
        put("order_url", {"url": orders[0]["url"], "provider": orders[0]["provider"]}, "web")

    # ---- contact and social
    put("phone", phone10(ld.get("telephone")), "web:jsonld")
    put("phone", first(*[phone10(x) for x in links.get("phones") or []]), "web")
    put("phone", phone10(p.get("tel")), "directory")
    put("phone", phone10(d[6]) if d else None, "dohmh")
    put("phone", phone10(osm.get("phone") or osm.get("contact:phone")) if osm else None, "osm")
    put("email", first(*(links.get("emails") or [])), "web")
    social = links.get("social") or {}
    put("instagram", p.get("instagram"), "directory")
    put("instagram", social.get("instagram"), "web")
    put("instagram", wd.get("instagram") if wd else None, "wikidata")
    put("tiktok", social.get("tiktok"), "web")

    # ---- city records
    if d and d[8] in ("A", "B", "C"):
        put("health_grade", {"grade": d[8], "date": d[9]}, "dohmh")
    liq = [r[0] for r in sla if r]
    if "full_bar" in liq:
        put("liquor", "full_bar", "sla")
    elif "beer_wine" in liq:
        put("liquor", "beer_wine", "sla")
    elif d and p["category"] in ("food", "coffee"):
        put("liquor", "none", "inferred:dohmh_no_sla")
    if dining:
        put("outdoor_seating", True, "dining_out")
    if osm and osm.get("outdoor_seating") in ("yes", "no"):
        put("outdoor_seating", osm["outdoor_seating"] == "yes", "osm")

    # ---- landmark
    if mt.get("lpc_landmark"):
        r = db.execute("select name, designated, kind from od_landmarks where lp_number=?", (mt["lpc_landmark"][0][0],)).fetchone()
        put("landmark", {"type": "nyc_landmark", "name": r[0], "designated": r[1]}, "lpc")
    if mt.get("scenic"):
        r = db.execute("select name, designated from od_scenic where lp_number=?", (mt["scenic"][0][0],)).fetchone()
        put("landmark", {"type": "scenic_landmark", "name": r[0], "designated": r[1]}, "lpc")
    if b and b[3]:
        put("landmark", {"type": "nyc_landmark", "name": b[3], "built": b[0], "architect": b[1]}, "lpc")
    if wd:
        her = json.loads(wd["heritage"] or "[]")
        if her:
            put("landmark", {"type": "heritage", "name": ", ".join(her)}, "wikidata")
    if b and b[2]:
        put("landmark", {"type": "historic_district", "name": b[2], "built": b[0], "architect": b[1]}, "lpc")

    # ---- wiki ids
    if wp and wp.get("url"):
        put("wikipedia_url", wp["url"], "wikipedia")
    if wd:
        put("wikidata_id", wd["qid"], "wikidata")
        aw = json.loads(wd["awards"] or "[]")
        if aw:
            s["awards"] = aw

    # ---- website status
    if web:
        put("website_status", STATUS.get(web.get("site_status") or "", web.get("site_status")), "web")

    # ---- extras
    if osm:
        put("wheelchair", osm.get("wheelchair") if osm.get("wheelchair") in ("yes", "no", "limited") else None, "osm")
        diet = {k.split(":", 1)[1]: v for k, v in osm.items() if k.startswith("diet:") and v in ("yes", "only")}
        put("diet", diet, "osm")
    put("gift_url", first(*(links.get("gift") or [])), "web")
    put("events_url", first(*(links.get("events") or [])), "web")
    if mt.get("parks"):
        r = db.execute("select name, type, acres, acquired, waterfront from od_parks where id=?", (mt["parks"][0][0],)).fetchone()
        put("park", {"name": r[0], "type": r[1], "acres": r[2], "acquired": r[3], "waterfront": bool(r[4])}, "nyc_parks")

    # ---- closed / dead signals
    reasons = []
    if web:
        st = web.get("site_status")
        if st in ("dead", "parked"):
            reasons.append(f"website {st}")
        if st == "isp_blocked":
            reasons.append("website flagged unsafe (ISP filter)")
        if st == "redirected":
            reasons.append(f"website redirects to {web.get('final_url')}")
        said = web.get("said") or []  # the site's own text, read with today's pattern (see run())
        if said:
            # Strong only within the first 4,000 characters of the home page and not an anniversary
            # ("thank you for 100 years"); deeper mentions are usually history. Dec 3 review of 54
            # sites: about half the strong ones are real closings, so this is a list for a human.
            top = [(ph, pos, ctx) for ph, pos, ctx in said if pos < 4000 and not ph.lower().startswith("thank you")]
            ph, _, ctx = (top or said)[0]
            reasons.append(("site says: " if top else "site mentions: ") + f"{ph} (“{ctx}”)")
    if wd:
        cl = json.loads(wd["json"] or "{}").get("claims", {})
        if cl.get("P576") or cl.get("P3999"):
            reasons.append("wikidata: dissolved/closed")
        elif re.match(r"(former|defunct|closed)\b", (wd.get("description") or "").lower()):
            reasons.append(f"wikidata: {wd['description'][:60]}")
    if osm and any(k.startswith(("disused:", "was:")) for k in osm):
        reasons.append("osm: disused")
    if d and d[10] and d[10] < "2024-06-01" and p["category"] in ("food", "coffee", "bar"):
        # Venues (theaters, concert halls) keep stale concession permits: only eateries count.
        reasons.append(f"dohmh: last inspected {d[10]}")
    if reasons:
        s["closed_signals"] = reasons
        # strong: the place or a curated source says so, or two independent signals agree;
        # weak: one indirect signal (a dead site or a stale inspection), worth a human look first.
        # (Wikidata's P576/P3999 alone is not enough: The Battery and the Transit Museum carry one)
        direct = any(r.startswith(("site says", "osm:")) or (r.startswith("wikidata:") and "dissolved" not in r) for r in reasons)
        s["closed_strength"] = "strong" if direct or len(reasons) >= 2 else "weak"
    s["sources"] = src
    s["match_ids"] = {k: v[0][0] for k, v in mt.items()}
    return s


def run(args) -> None:
    db = connect()
    with Run(db, "summarize", {"tier": args.tier, "ids": args.ids}) as run_:
        where, params = "1=1", []
        if args.tier:
            where, params = "tier=?", [args.tier]
        if args.ids:
            ids = args.ids.split(",")
            where, params = f"id in ({','.join('?' * len(ids))})", ids
        cols = ["id", "name", "category", "kind", "detail", "tier", "tel", "instagram", "website"]
        places = [dict(zip(cols, r)) for r in db.execute(f"select {', '.join(cols)} from places where {where} order by tier desc, id", params)]
        mts = load_matches(db)
        # The raw store, read-only: logo sizes and theme-color from bytes already held (no fetching).
        raw = sqlite3.connect(f"file:{RAW_DB.as_posix()}?mode=ro", uri=True, timeout=60) if RAW_DB.exists() else None
        webmap = {pid: u for pid, u in db.execute("select place_id, url from web_place")}
        webs = {}
        # The home page text lives in web_sites.text_snippet (not in extract): read it here for the
        # closed check, keeping only the matches, so 40k pages of text don't sit in memory.
        for row in db.execute("select url, final_url, status, site_status, extract, text_snippet from web_sites"):
            w = dict(zip(["url", "final_url", "status", "site_status", "extract"], row[:5]))
            if NO_FETCH.search(host_of(row[0])) or NO_FETCH.search(host_of(row[1] or "")):
                # Read before the host was known to be a platform or generated directory (edan.io...):
                # none of its content counts as the venue's own.
                w.update(site_status="platform", extract=None, said=[])
            else:
                # (phrase, offset, the words around it): a closing notice tends to sit near the top;
                # history ("in 2010 X closed its doors") deeper in the about text.
                t = row[5] or ""
                w["said"] = [(m.group(0), m.start(), " ".join(t[max(0, m.start() - 80): m.end() + 60].split()))
                             for m in CLOSED_TEXT.finditer(t)][:3]
            webs[row[0]] = w
        commons: dict[str, list] = defaultdict(list)
        for row in db.execute("""select cp.place_id, cp.via, f.file_title, f.thumb_url, f.credit, f.license, f.license_url, f.desc_url
                                 from commons_place cp join commons_files f using (file_title)
                                 where f.thumb_url is not null and f.license is not null order by cp.place_id, cp.rank"""):
            commons[row[0]].append(dict(zip(["place_id", "via", "file_title", "thumb_url", "credit", "license", "license_url", "desc_url"], row)))
        prog = Progress("summarize", len(places), every=30)
        t = now_iso()
        OUT.mkdir(exist_ok=True)
        rows_csv = []
        closed = []
        db.execute("begin immediate")
        if not args.ids and not args.tier:
            db.execute("delete from place_summary")
        with io.open(OUT / "place_summary.jsonl", "w", encoding="utf-8") as jf:
            for p in places:
                if STOP.is_set():
                    break
                s = summarize_place(db, p, mts.get(p["id"], {}), webs.get(webmap.get(p["id"], "")), commons.get(p["id"], []), raw)
                db.execute("insert or replace into place_summary values (?,?,?)", (p["id"], jdump(s), t))
                jf.write(jdump(s) + "\n")
                rows_csv.append(flat(s))
                if s.get("closed_signals"):
                    closed.append({"place_id": p["id"], "name": p["name"], "tier": p["tier"], "category": p["category"],
                                   "website": p["website"], "strength": s["closed_strength"],
                                   "reasons": " | ".join(s["closed_signals"])})
                prog.tick()
        db.execute("commit")
        cols_csv = ["place_id", "name", "category", "kind", "tier"] + [c for f in FIELDS for c in (f, f + "_source")] + ["closed_signals"]
        with io.open(OUT / "place_summary.csv", "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols_csv, extrasaction="ignore")
            w.writeheader()
            w.writerows(rows_csv)
        with io.open(OUT / "closed_candidates.csv", "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=["place_id", "name", "tier", "category", "website", "strength", "reasons"])
            w.writeheader()
            w.writerows(closed)
        prog.report(final=True)
        run_.note = f"{len(rows_csv)} places, {len(closed)} closed candidates"
        log(f"[summarize] wrote out/place_summary.csv, .jsonl, out/closed_candidates.csv ({len(closed)} candidates)")


def flat(s: dict) -> dict:
    r = {k: s.get(k) for k in ("place_id", "name", "category", "kind", "tier")}
    for f in FIELDS:
        v = s.get(f)
        if isinstance(v, dict) and f in ("booking_url", "order_url"):
            v = v.get("url") or f"{v.get('provider')}:{v.get('id')}"
        elif isinstance(v, dict) and f in ("photo", "site_image", "cover"):
            v = v.get("url")
        elif isinstance(v, list) and f in ("photo_strip", "logos"):
            v = " ".join(j["url"] for j in v)
        elif isinstance(v, (dict, list)):
            v = jdump(v)
        r[f] = v
        r[f + "_source"] = s.get("sources", {}).get(f)
    r["closed_signals"] = " | ".join(s.get("closed_signals", []))
    return r


def coverage(args) -> None:
    db = connect()
    rows = [json.loads(j) for (j,) in db.execute("select json from place_summary")]
    if args.tier:
        rows = [r for r in rows if r["tier"] == args.tier]
    looked = {pid for (pid,) in db.execute("select place_id from web_place")}
    groups: dict[str, list] = {"all": rows}
    for r in rows:
        groups.setdefault(f"tier {r['tier']}", []).append(r)
        groups.setdefault(r["category"], []).append(r)
    web_rows = [r for r in rows if r["place_id"] in looked]
    if web_rows and len(web_rows) < len(rows):
        groups["web-sampled"] = web_rows
    names = list(groups)
    width = max(len(f) for f in FIELDS) + 1
    lines = ["field".ljust(width) + "".join(n[:11].rjust(12) for n in names),
             "places".ljust(width) + "".join(str(len(groups[n])).rjust(12) for n in names)]
    for f in FIELDS:
        cells = []
        for n in names:
            g = groups[n]
            if f == "website_status":
                k = sum(1 for r in g if r.get(f) == "ok")
            else:
                k = sum(1 for r in g if r.get(f) not in (None, "", [], {}))
            cells.append(f"{100 * k / len(g):.1f}%".rjust(12) if g else "-".rjust(12))
        lines.append((f if f != "website_status" else "website ok").ljust(width) + "".join(cells))
    out = "\n".join(lines)
    print(out)
    with io.open(OUT / "coverage.txt", "w", encoding="utf-8") as fh:
        fh.write(out + "\n")
    log(f"[coverage] {len(rows)} places; table in out/coverage.txt")
