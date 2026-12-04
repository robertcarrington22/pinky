"""Upload the card-worthy fields of place_summary (scripts/enrich/out/enrich.sqlite) to
public.poi_details (migration 20261203000070_poi_details.sql) through load_poi_details(), which a
one-time secret guards (only its sha256 is stored), like scripts/overture/upload_overture.py.
No service key needed. Run `summarize` first.

    python scripts/enrich/upload_details.py estimate   # rows and MB, nothing sent
    python scripts/enrich/upload_details.py secret     # make a secret, print the SQL to arm the loader
    # run the printed insert (MCP or SQL editor)
    python scripts/enrich/upload_details.py upload
    # then disarm: delete from private.poi_details_secret;
"""

from __future__ import annotations

import hashlib
import io
import json
import secrets
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from core import DB_PATH, HERE, ROOT  # noqa: E402

SECRET = HERE / ".details_secret"
APP_ENV = ROOT / "app" / ".env.example"
BATCH = 2000
SOURCE_FAMILY = {"web:jsonld": "web", "web:text": "web", "web:page": "web", "web:link": "web", "web": "web",
                 "commons:p18": "commons", "commons:geo": "commons"}


def landmark_label(lm: dict | None) -> str | None:
    if not lm:
        return None
    t = lm.get("type")
    if t == "nyc_landmark":
        return "NYC Landmark"
    if t == "scenic_landmark":
        return "NYC Scenic Landmark"
    if t == "heritage":
        n = lm.get("name") or ""
        return "National Register of Historic Places" if "National Register" in n else ("National Historic Landmark" if "National Historic Landmark" in n else None)
    if t == "historic_district":
        return (lm.get("name") or "")[:120] or None
    return None


def row_for(s: dict) -> list | None:
    src = s.get("sources", {})
    photo = s.get("photo") or {}
    book = s.get("booking_url") or {}
    hg = s.get("health_grade") or {}
    year = s.get("opened_year")
    if year and src.get("opened_year") == "osm":
        year = None  # too often a building or renovation date
    used = {k: v for k, v in {
        "photo": photo.get("url"), "opened_year": year, "hours": s.get("hours"), "price_range": s.get("price_range"),
        "booking": book.get("url"), "menu_url": s.get("menu_url"), "health_grade": hg.get("grade"),
        "liquor": s.get("liquor") if s.get("liquor") in ("full_bar", "beer_wine") else None,
        "outdoor": True if s.get("outdoor_seating") is True else None, "landmark": landmark_label(s.get("landmark")),
        "wikipedia_url": s.get("wikipedia_url")}.items() if v not in (None, "", {}, [])}
    if not used:
        return None
    fam = {"photo": "photo", "opened_year": "opened_year", "hours": "hours", "price_range": "price_range", "booking": "booking_url",
           "menu_url": "menu_url", "health_grade": "health_grade", "liquor": "liquor", "outdoor": "outdoor_seating",
           "landmark": "landmark", "wikipedia_url": "wikipedia_url"}
    sources = sorted({SOURCE_FAMILY.get(src.get(fam[k], ""), src.get(fam[k], "").split(":")[0]) for k in used} - {""})
    return [s["place_id"], photo.get("url") if used.get("photo") else None, (photo.get("credit") or "")[:200] or None,
            (photo.get("license") or "")[:40] or None, used.get("opened_year"), used.get("hours"),
            used.get("price_range"), (book.get("url") or "")[:400] or None, book.get("provider") if used.get("booking") else None,
            (used.get("menu_url") or "")[:400] or None, used.get("health_grade"), hg.get("date") if used.get("health_grade") else None,
            used.get("liquor"), used.get("outdoor"), used.get("landmark"), used.get("wikipedia_url"), sources, date.today().isoformat()]


def rows() -> list[list]:
    db = sqlite3.connect(DB_PATH)
    out = []
    for (j,) in db.execute("select json from place_summary"):
        r = row_for(json.loads(j))
        if r:
            out.append(r)
    return out


def estimate() -> None:
    rs = rows()
    data = sum(len(json.dumps(r, separators=(",", ":"))) for r in rs)
    # Postgres: ~24 B tuple header + ~8 B alignment/null bitmap per row; text ~ its bytes; jsonb a bit
    # larger than its JSON; a btree index on a 24-char text key ~ 60 B a row; TOAST is unlikely.
    heap = data * 1.05 + len(rs) * 32
    idx = len(rs) * 60
    print(f"{len(rs)} rows; ~{data / len(rs) if rs else 0:.0f} B of data a row; "
          f"~{(heap + idx) / 1e6:.1f} MB in Postgres (heap {heap / 1e6:.1f} MB + pkey {idx / 1e6:.1f} MB)")
    total = sqlite3.connect(DB_PATH).execute("select count(*) from places").fetchone()[0]
    done = sqlite3.connect(DB_PATH).execute("select count(*) from place_summary").fetchone()[0]
    if done and done < total:
        print(f"(summary covers {done} of {total} places; scaled to all: ~{(heap + idx) / 1e6 * total / done:.1f} MB if the rate holds)")


def app_env() -> dict[str, str]:
    env = {}
    for line in io.open(APP_ENV, encoding="utf-8"):
        if "=" in line and not line.startswith("#"):
            k, v = line.strip().split("=", 1)
            env[k] = v
    return env


def post(url: str, key: str, body: dict) -> int:
    req = urllib.request.Request(url, data=json.dumps(body).encode(),
                                 headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return int(json.load(r))
        except urllib.error.HTTPError as e:
            if attempt == 3:
                raise RuntimeError(e.read().decode("utf-8", "replace")) from e
        except urllib.error.URLError:
            if attempt == 3:
                raise
        time.sleep(2 * (attempt + 1))
    return 0


def upload() -> None:
    env = app_env()
    url = env["EXPO_PUBLIC_SUPABASE_URL"].rstrip("/") + "/rest/v1/rpc/load_poi_details"
    key = env["EXPO_PUBLIC_SUPABASE_KEY"]
    secret = io.open(SECRET, encoding="utf-8").read().strip()
    rs, total = rows(), 0
    for i in range(0, len(rs), BATCH):
        total += post(url, key, {"secret": secret, "rows": rs[i:i + BATCH]})
        print(f"{total} rows", file=sys.stderr, end="\r")
    print(f"\n{total} rows upserted; now run: delete from private.poi_details_secret;", file=sys.stderr)


def main() -> None:
    cmd = sys.argv[1:]
    if cmd == ["secret"]:
        s = secrets.token_urlsafe(32)
        io.open(SECRET, "w", encoding="utf-8").write(s)
        print(f"insert into private.poi_details_secret values ('{hashlib.sha256(s.encode()).hexdigest()}');")
    elif cmd == ["estimate"]:
        estimate()
    elif cmd == ["upload"]:
        upload()
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
