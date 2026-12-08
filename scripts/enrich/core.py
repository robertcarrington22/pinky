"""Shared plumbing for the enrichment pipeline: the local SQLite store, logging and progress,
polite HTTP, name folding and similarity, distance, and a grid index of the directory for
matching outside records to our places. Stdlib only.
"""

from __future__ import annotations

import gzip
import io
import json
import math
import os
import re
import sqlite3
import sys
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import zlib
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
from pathlib import Path

HERE = Path(__file__).parent
ROOT = HERE.parent.parent
# PINKY_ENRICH_OUT moves the working DB, logs and outputs (e.g. outside OneDrive, whose sync can lock
# out/enrich.sqlite mid-write: "database is locked", Dec 3); copy them back to out/ afterwards.
OUT = Path(os.environ.get("PINKY_ENRICH_OUT") or HERE / "out")
DB_PATH = OUT / "enrich.sqlite"
LOG_PATH = OUT / "run.log"

UA = "PinkyPlacesBot/0.1 (+https://pinky.expo.app/support/)"
STOP = threading.Event()  # set on Ctrl-C: stages finish the item in hand, commit and return

# --------------------------------------------------------------------------------------------
# Logging and progress

_log_lock = threading.Lock()


def log(msg: str) -> None:
    line = f"{datetime.now().strftime('%Y-%m-%d %H:%M:%S')} {msg}"
    with _log_lock:
        print(line, flush=True)
        OUT.mkdir(parents=True, exist_ok=True)
        with io.open(LOG_PATH, "a", encoding="utf-8") as f:
            f.write(line + "\n")


class Progress:
    """A one-line status every `every` seconds: done/total, rate, ETA."""

    def __init__(self, stage: str, total: int, every: float = 30.0):
        self.stage, self.total, self.every = stage, total, every
        self.done = 0
        self.extra: dict[str, int] = {}
        self.t0 = self.last = time.time()

    def tick(self, n: int = 1, **counts: int) -> None:
        self.done += n
        for k, v in counts.items():
            self.extra[k] = self.extra.get(k, 0) + v
        if time.time() - self.last >= self.every:
            self.report()

    def report(self, final: bool = False) -> None:
        self.last = time.time()
        el = max(self.last - self.t0, 1e-6)
        rate = self.done / el
        left = (self.total - self.done) / rate if rate > 0 and self.total else 0
        extra = " ".join(f"{k}={v}" for k, v in sorted(self.extra.items()))
        tag = "done" if final else "status"
        log(f"[{self.stage}] {tag} {self.done}/{self.total} {rate * 60:.0f}/min "
            f"elapsed {fmt_dur(el)} eta {fmt_dur(left)} {extra}".rstrip())


def fmt_dur(s: float) -> str:
    s = int(s)
    return f"{s // 3600}h{s % 3600 // 60:02d}m" if s >= 3600 else f"{s // 60}m{s % 60:02d}s"


# --------------------------------------------------------------------------------------------
# Database

SCHEMA = """
create table if not exists places (
  id text primary key, name text not null, search_name text, category text, kind text, detail text,
  lat real, lng real, address text, website text, instagram text, tel text, tier int, exported_at text);
create index if not exists places_tier on places(tier);

create table if not exists runs (
  id integer primary key autoincrement, stage text, args text, started_at text, finished_at text,
  status text, note text);

-- Every unit of work (a bulk dataset, a tile, a place's website, a title) logs here, so a rerun
-- skips what's done and --refresh-days redoes what's stale.
create table if not exists fetch_log (
  source text not null, key text not null, status text, error text, fetched_at text,
  primary key (source, key));

create table if not exists matches (
  place_id text not null, source text not null, source_id text not null, score real, distance_m real,
  name_sim real, matched_at text, primary key (place_id, source, source_id));
create index if not exists matches_source on matches(source, source_id);

-- NYC Open Data
create table if not exists od_dohmh (
  camis text primary key, name text, boro text, building text, street text, zipcode text, phone text,
  cuisine text, grade text, grade_date text, last_inspection text, bbl text, bin text, lat real, lng real, json text);
create table if not exists od_sla (
  license_id text primary key, name text, legal_name text, class text, description text, liquor text,
  address text, zipcode text, county text, original_issue text, last_issue text, expiration text,
  lat real, lng real, json text);
create table if not exists od_dining_out (
  id text primary key, name text, legal_name text, street text, borough text, license_type text,
  status text, issued text, bin text, bbl text, lat real, lng real, json text);
create table if not exists od_landmarks (   -- LPC individual landmark sites (points + name)
  lp_number text primary key, name text, address text, bbl text, designated text, kind text, status text,
  lat real, lng real, json text);
create table if not exists od_lpc_buildings ( -- LPC building database (polygons): year built, architect, district
  id text primary key, bin text, bbl text, address text, date_built text, architect text, style text,
  use_orig text, building_name text, hist_dist text, landmark text, bbox text, geom text);
create table if not exists od_scenic (lp_number text primary key, name text, designated text, json text);
create table if not exists od_parks (
  id text primary key, name text, sign_name text, type text, subcategory text, acres real, acquired text,
  waterfront int, address text, bbox text, geom text, lat real, lng real, json text);

-- Wikidata, Wikipedia, Commons
create table if not exists wd_items (       -- every item with coordinates in the five boroughs (tile scan)
  qid text primary key, label text, description text, lat real, lng real, p31 text, tile text);
create table if not exists wd_entities (    -- full detail for matched items (wbgetentities)
  qid text primary key, label text, description text, p31 text, inception text, image text, website text,
  instagram text, heritage text, architect text, awards text, enwiki text, ids text, json text, fetched_at text);
create table if not exists wp_summary (
  title text primary key, extract text, description text, thumbnail text, url text, license text,
  json text, fetched_at text);
create table if not exists commons_files (
  file_title text primary key, thumb_url text, full_url text, width int, height int, author text,
  credit text, license text, license_url text, desc_url text, lat real, lng real, json text, fetched_at text);
create table if not exists commons_place (
  place_id text not null, file_title text not null, via text, distance_m real, rank int,
  primary key (place_id, file_title));

-- OpenStreetMap
create table if not exists osm_elements (
  osm_id text primary key, name text, lat real, lng real, tags text, tile text);

-- Websites
create table if not exists web_sites (       -- one row per normalized site URL (places can share one)
  url text primary key, final_url text, status int, content_type text, site_status text, error text,
  pages text, extract text, text_snippet text, fetched_at text);
create table if not exists web_place (place_id text primary key, url text);

create table if not exists place_summary (place_id text primary key, json text, built_at text);
"""


def connect(path: Path = DB_PATH) -> sqlite3.Connection:
    OUT.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=60, isolation_level=None, check_same_thread=False)
    db.execute("pragma journal_mode=wal")
    db.execute("pragma synchronous=normal")
    db.executescript(SCHEMA)
    return db


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def is_fresh(db: sqlite3.Connection, source: str, key: str, refresh_days: float | None) -> bool:
    """True when this unit of work was done (status ok or a permanent miss) and isn't stale."""
    row = db.execute("select status, fetched_at from fetch_log where source=? and key=?", (source, key)).fetchone()
    if not row or row[0] in ("error", "started"):
        return False
    if refresh_days is None:
        return True
    when = datetime.strptime(row[1], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) - when < timedelta(days=refresh_days)


def done_keys(db: sqlite3.Connection, source: str, refresh_days: float | None) -> set[str]:
    q = "select key, fetched_at from fetch_log where source=? and status not in ('error','started')"
    if refresh_days is None:
        return {k for k, _ in db.execute(q, (source,))}
    cut = (datetime.now(timezone.utc) - timedelta(days=refresh_days)).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {k for k, t in db.execute(q, (source,)) if t >= cut}


def mark(db: sqlite3.Connection, source: str, key: str, status: str, error: str | None = None) -> None:
    db.execute("insert or replace into fetch_log values (?,?,?,?,?)", (source, key, status, (error or "")[:500] or None, now_iso()))


class Run:
    """Context manager recording a stage run in `runs`."""

    def __init__(self, db: sqlite3.Connection, stage: str, args: dict):
        self.db, self.stage, self.args = db, stage, args

    def __enter__(self) -> "Run":
        cur = self.db.execute("insert into runs(stage, args, started_at, status) values (?,?,?, 'running')",
                              (self.stage, json.dumps(self.args, default=str), now_iso()))
        self.id = cur.lastrowid
        self.note = ""
        log(f"[{self.stage}] start {json.dumps(self.args, default=str)}")
        return self

    def __exit__(self, et, ev, tb) -> bool:
        status = "interrupted" if (STOP.is_set() or et is KeyboardInterrupt) else ("error" if et else "ok")
        self.db.execute("update runs set finished_at=?, status=?, note=? where id=?",
                        (now_iso(), status, (self.note or (repr(ev) if ev else ""))[:1000], self.id))
        log(f"[{self.stage}] {status} {self.note}")
        if et is KeyboardInterrupt:
            STOP.set()
            return True
        return False


# --------------------------------------------------------------------------------------------
# HTTP

class HttpError(Exception):
    def __init__(self, status: int, msg: str):
        super().__init__(f"{status} {msg}")
        self.status = status


def http_get(url: str, *, timeout: float = 30, max_bytes: int = 50_000_000, headers: dict | None = None,
             data: bytes | None = None, retries: int = 3, backoff: float = 5) -> tuple[bytes, str, int, dict]:
    """GET (or POST with data); returns (body, final_url, status, headers). Retries 429/5xx."""
    h = {"User-Agent": UA, "Accept-Encoding": "gzip, deflate"}
    h.update(headers or {})
    last: Exception | None = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, data=data, headers=h)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                body = r.read(max_bytes + 1)
                enc = (r.headers.get("Content-Encoding") or "").lower()
                if enc == "gzip":
                    body = gzip.decompress(body)
                elif enc == "deflate":
                    try:
                        body = zlib.decompress(body)
                    except zlib.error:
                        body = zlib.decompress(body, -zlib.MAX_WBITS)
                return body, r.geturl(), r.status, dict(r.headers)
        except urllib.error.HTTPError as e:
            last = HttpError(e.code, str(e.reason))
            if e.code in (429, 500, 502, 503, 504) and attempt < retries:
                wait = backoff * (attempt + 1)
                ra = e.headers.get("Retry-After") if e.headers else None
                if ra and ra.isdigit():
                    wait = max(wait, min(int(ra), 120))
                time.sleep(wait)
                continue
            raise last from e
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
            last = e
            if attempt < retries:
                time.sleep(backoff * (attempt + 1))
                continue
            raise
    raise last  # type: ignore[misc]


def get_json(url: str, **kw) -> object:
    body, *_ = http_get(url, **kw)
    return json.loads(body.decode("utf-8"))


# --------------------------------------------------------------------------------------------
# Names, addresses, distance

GENERIC = set("""
the and of at on in by a an nyc ny new york brooklyn manhattan queens bronx staten island
restaurant restaurants resto bar bars pub tavern lounge cafe caffe coffee tea shop shoppe store
kitchen grill grille house food foods deli delicatessen pizza pizzeria bakery market express place
inc llc corp co company group ltd the nyc's thai sushi chinese mexican italian japanese korean
indian french american halal taqueria bistro trattoria cantina diner eatery spot room club
wine wines beer liquor liquors spirits cocktail cocktails park playground garden gardens museum
gallery studio center centre hotel street st ave avenue east west north south""".split())

KIND_WORDS = {"park", "garden", "playground", "plaza", "museum", "grill", "bar", "cafe", "restaurant", "shop", "store",
              "hotel", "gallery", "fountain", "pier", "market", "lounge", "tavern", "pub", "bakery", "deli"}
_NON = re.compile(r"[^a-z0-9]+")


def fold(s: str | None) -> str:
    if not s:
        return ""
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = s.replace("&", " and ").replace("+", " and ")
    s = s.replace("'", "").replace("’", "").replace("`", "")
    return _NON.sub(" ", s).strip()


def tokens(f: str) -> list[str]:
    return [t for t in f.split() if t]


_DROP = {"the", "and", "of", "at", "inc", "llc", "corp", "co", "ltd", "nyc", "ny"}


def _stem(t: str) -> str:
    """Katz's / KATZ / Katzs, Rao's / RAOS: plural and possessive s don't decide a match."""
    return t[:-1] if len(t) > 3 and t.endswith("s") and not t.endswith("ss") else t


def name_sim(a: str, b: str) -> float:
    """0..1 similarity of two place names (folded or not). Rewards a distinctive name contained in
    a longer one ("Russ & Daughters" in "RUSS & DAUGHTERS CAFE") but not a generic one ("Pizza")."""
    fa, fb = fold(a), fold(b)  # idempotent on folded names
    if not fa or not fb:
        return 0.0
    if fa == fb:
        return 1.0
    ta = [_stem(t) for t in fa.split() if t not in _DROP] or fa.split()
    tb = [_stem(t) for t in fb.split() if t not in _DROP] or fb.split()
    ja, jb = " ".join(ta), " ".join(tb)
    if ja == jb or ja.replace(" ", "") == jb.replace(" ", ""):
        return 0.97
    r = SequenceMatcher(None, ja, jb).ratio()
    # Spelling closeness must come from the words that matter: "Atlas Restaurant" and "Gabwal
    # Restaurant" share a long generic word, not a name ("Picky Barista" / "Peaky Barista" still pass).
    da, db_ = [t for t in ta if t not in GENERIC], [t for t in tb if t not in GENERIC]
    if da and db_:
        r = min(r, SequenceMatcher(None, " ".join(da), " ".join(db_)).ratio() + 0.15)
    sa, sb = set(ta), set(tb)
    small, big = (sa, sb) if len(sa) <= len(sb) else (sb, sa)
    if small and small <= big:
        # The shorter name inside the longer one counts when it carries at least half of the
        # longer one's distinctive words: "Smalls" in "Smalls Jazz Club" yes, "Prospect Park" in
        # "Boat House on the Lullwater of the Lake in Prospect Park" no.
        distinct = [t for t in small if len(t) >= 3 and t not in GENERIC and not t.isdigit()]
        big_distinct = [t for t in big if (len(t) >= 3 and t not in GENERIC) or t.isdigit()] or list(big)
        cover = len([t for t in small if t in big_distinct]) / len(big_distinct)
        if distinct and cover >= 0.5:
            # a different kind of place ("The Cloisters" / "The Cloisters Grill", "City Hall" /
            # "City Hall Park") is related, not the same: capped below the near-exact bar
            r = max(r, 0.88 if (big - small) & KIND_WORDS else 0.84 + 0.12 * cover)
        elif distinct:
            r = max(r, 0.70 + 0.1 * cover)
        elif len(small) >= 2:
            r = max(r, 0.70 + 0.1 * len(small) / len(big))
    # Weighted token overlap: distinctive words and numbers count fully, generic ones a little,
    # so "Soho 59" and "Soho Diner" share only "soho" (0.43), not everything that matters.
    def w(t: str) -> float:
        return 0.3 if t in GENERIC else 1.0
    inter = sum(w(t) for t in sa & sb)
    union = sum(w(t) for t in sa | sb)
    if union and any(w(t) == 1.0 for t in sa & sb):
        j = inter / union
        if j >= 0.5:
            r = max(r, 0.55 + 0.4 * j)
    # Different street numbers or numbered names are different places ("190 Bowery", "183 Bowery").
    na, nb = {t for t in sa if t.isdigit()}, {t for t in sb if t.isdigit()}
    if na and nb and not na & nb:
        r = min(r, 0.6)
    if (sa ^ sb) & KIND_WORDS:  # one says park/grill/museum and the other doesn't
        r = min(r, 0.88)
    return min(r, 0.99)


_HN = re.compile(r"^\s*(\d+[a-z]?(?:-\d+[a-z]?)?)\b", re.I)


def house_number(addr: str | None) -> str:
    m = _HN.match(addr or "")
    return m.group(1).lower() if m else ""


def haversine(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    p = math.pi / 180
    a = (math.sin((lat2 - lat1) * p / 2) ** 2 +
         math.cos(lat1 * p) * math.cos(lat2 * p) * math.sin((lng2 - lng1) * p / 2) ** 2)
    return 12_742_000 * math.asin(math.sqrt(a))


NYC_BBOX = (40.477, -74.26, 40.918, -73.70)  # south, west, north, east (same box as the directory)


# --------------------------------------------------------------------------------------------
# A grid index of the directory

class PlaceIndex:
    CELL = 0.001  # degrees (~111 m north-south, ~84 m east-west)

    def __init__(self, db: sqlite3.Connection, where: str = "1=1"):
        self.cells: dict[tuple[int, int], list[tuple]] = {}
        self.by_id: dict[str, tuple] = {}
        for pid, name, cat, kind, detail, lat, lng, addr, tier in db.execute(
                f"select id, name, category, kind, detail, lat, lng, address, tier from places where {where}"):
            if lat is None:
                continue
            rec = (pid, fold(name), cat, lat, lng, house_number(addr), tier, kind, detail, name)
            self.by_id[pid] = rec
            self.cells.setdefault((int(lat / self.CELL), int(lng / self.CELL)), []).append(rec)

    def near(self, lat: float, lng: float, radius_m: float):
        dl = int(radius_m / 111_000 / self.CELL) + 1
        dg = int(radius_m / 84_000 / self.CELL) + 1
        ci, cj = int(lat / self.CELL), int(lng / self.CELL)
        for i in range(ci - dl, ci + dl + 1):
            for j in range(cj - dg, cj + dg + 1):
                for rec in self.cells.get((i, j), ()):
                    d = haversine(lat, lng, rec[3], rec[4])
                    if d <= radius_m:
                        yield rec, d


def match_records(db: sqlite3.Connection, idx: PlaceIndex, source: str, records, *, radius: float,
                  accept, categories: set[str] | None = None, per_place: int = 1) -> int:
    """Match outside records to directory places. `records` yields dicts with id, names (list),
    lat, lng and optionally hn (house number). `accept(sim, dist, hn_match, place)` decides. Keeps
    the best `per_place` records per place, replacing this source's earlier matches."""
    best: dict[str, list[tuple]] = {}
    for rec in records:
        if rec.get("lat") is None or rec.get("lng") is None:
            continue
        names = [fold(n) for n in rec["names"] if n]
        names = [n for n in names if n]
        if not names:
            continue
        for p, d in idx.near(rec["lat"], rec["lng"], radius):
            if categories and p[2] not in categories:
                continue
            sim = max(name_sim(p[1], n) for n in names)
            if sim < 0.5:
                continue
            hn = bool(rec.get("hn") and p[5] and rec["hn"].replace(" ", "").replace("-", "") == p[5].replace("-", ""))
            if not accept(sim, d, hn, p):
                continue
            score = sim + (0.04 if hn else 0) - 0.08 * d / radius
            lst = best.setdefault(p[0], [])
            lst.append((score, rec["id"], d, sim))
    t = now_iso()
    db.execute("begin immediate")
    db.execute("delete from matches where source=?", (source,))
    n = 0
    for pid, lst in best.items():
        lst.sort(reverse=True)
        seen = set()
        for score, sid, d, sim in lst:
            if sid in seen:
                continue
            seen.add(sid)
            db.execute("insert or replace into matches values (?,?,?,?,?,?,?)",
                       (pid, source, str(sid), round(score, 3), round(d, 1), round(sim, 3), t))
            n += 1
            if len(seen) >= per_place:
                break
    db.execute("commit")
    return n


# --------------------------------------------------------------------------------------------
# Geometry (point in polygon for GeoJSON in lng/lat)

def _ring_contains(ring, x: float, y: float) -> bool:
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi:
            inside = not inside
        j = i
    return inside


def geom_contains(geom: dict, lng: float, lat: float) -> bool:
    t = geom.get("type")
    polys = [geom["coordinates"]] if t == "Polygon" else geom.get("coordinates", []) if t == "MultiPolygon" else []
    for poly in polys:
        if poly and _ring_contains(poly[0], lng, lat) and not any(_ring_contains(h, lng, lat) for h in poly[1:]):
            return True
    return False


def geom_bbox(geom: dict) -> tuple[float, float, float, float] | None:
    xs, ys = [], []

    def walk(c):
        if c and isinstance(c[0], (int, float)):
            xs.append(c[0]); ys.append(c[1])
        else:
            for x in c:
                walk(x)
    walk(geom.get("coordinates", []))
    return (min(xs), min(ys), max(xs), max(ys)) if xs else None


def geom_dist_m(geom: dict, lng: float, lat: float) -> float:
    """0 inside, else the distance to the nearest vertex (good enough for 'next to the park')."""
    if geom_contains(geom, lng, lat):
        return 0.0
    best = 1e12

    def walk(c):
        nonlocal best
        if c and isinstance(c[0], (int, float)):
            best = min(best, haversine(lat, lng, c[1], c[0]))
        else:
            for x in c:
                walk(x)
    walk(geom.get("coordinates", []))
    return best


def host_of(url: str) -> str:
    try:
        h = (urllib.parse.urlsplit(url).hostname or "").lower()
    except ValueError:
        return ""
    return h[4:] if h.startswith("www.") else h


def jdump(o) -> str:
    return json.dumps(o, ensure_ascii=False, separators=(",", ":"), default=str)


def eprint(*a) -> None:
    print(*a, file=sys.stderr)
