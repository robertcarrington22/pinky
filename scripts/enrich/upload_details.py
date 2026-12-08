"""Upload the place cards (card_qa.py's output, out/cards.jsonl) to public.poi_details (migration
20261203000070_poi_details.sql) through load_poi_details(), which a one-time secret guards (only
its sha256 is stored), like scripts/overture/upload_overture.py. No service key needed. Run
`python run.py qa` first.

    python scripts/enrich/upload_details.py estimate [cards.jsonl]   # rows and MB, nothing sent
    python scripts/enrich/upload_details.py secret                   # make a secret, print the SQL to arm the loader
    # run the printed SQL (MCP or SQL editor)
    python scripts/enrich/upload_details.py upload [cards.jsonl]
    # then run the disarm SQL it prints, and delete scripts/enrich/.details_secret

The cards file defaults to out/cards.jsonl beside this script (out/ is gitignored, so a fresh
worktree may need the path of the checkout that ran the scraper).

Each row is the card in the app's PlaceSummary shape (app/src/lib/placeCard.ts), trimmed to the
fields the card reads: the QA's bookkeeping (fullness, dropped, closed flags), the directory's
own name/category/kind and the per-image page links stay local.
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import re
import secrets
import sys
import time
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from core import HERE, OUT, ROOT  # noqa: E402

SECRET = HERE / ".details_secret"
# The loader is shut between uploads (migration 20261208000074): arming lets anon call it again.
ARM = "grant execute on function public.load_poi_details(text, jsonb) to anon; insert into private.poi_details_secret values ('{}');"
DISARM = "delete from private.poi_details_secret; revoke execute on function public.load_poi_details(text, jsonb) from anon;"
APP_ENV = ROOT / "app" / ".env.example"
BATCH = 1500
MAX_CARD = 20000  # the table's check, in bytes of JSON


def _url(u: str | None) -> str | None:
    """Wikimedia thumbs carry tracking parameters the image doesn't need."""
    if not u:
        return None
    if "wikimedia.org/" in u:
        u = re.sub(r"\?utm_[^#]*$", "", u)
    return u


def _pick(d: dict | None, keys: tuple[str, ...]) -> dict | None:
    if not isinstance(d, dict):
        return None
    out = {k: d[k] for k in keys if d.get(k) not in (None, "", [], {})}
    return out or None


def card_for(c: dict) -> dict | None:
    """The card as the app reads it (PlaceSummary), or None when it has nothing to show."""
    out: dict = {}
    for k in ("website", "phone", "instagram", "kind_line", "hours_pattern", "menu_url", "menu_host"):
        v = c.get(k)
        if isinstance(v, str) and v.strip():
            out[k] = v.strip()
    cover = _pick(c.get("cover"), ("url", "kind", "credit", "theme_color"))
    if cover and cover.get("url") and cover.get("kind") and cover.get("credit"):
        cover["url"] = _url(cover["url"])
        out["cover"] = cover
    if isinstance(c.get("michelin"), dict) and c["michelin"].get("award") and c["michelin"].get("url"):
        out["michelin"] = {"award": c["michelin"]["award"], "url": c["michelin"]["url"]}
    if isinstance(c.get("hours"), dict) and any(c["hours"].values()):
        out["hours"] = c["hours"]
    for k in ("booking", "order"):
        v = _pick(c.get(k), ("url", "provider"))
        if v and v.get("url") and v.get("provider"):
            out[k] = v
    urls = [u for u in c.get("menu_urls") or [] if isinstance(u, str) and u]
    if urls:
        out["menu_urls"] = urls
    photos = []
    for p in c.get("photos") or []:
        if not isinstance(p, dict) or not p.get("url"):
            continue
        x = {"url": _url(p["url"])}
        if p.get("credit"):
            x["credit"] = p["credit"]
        # The QA's alt is always "Photo from <host>"; the card writes a better one ("Photo 2 of 5
        # from <host>") when there's none, so only a real description travels.
        if p.get("alt") and p["alt"] != f"Photo from {p.get('credit')}":
            x["alt"] = p["alt"]
        photos.append(x)
    if photos:
        out["photos"] = photos
    q = _pick(c.get("quote"), ("text", "credit", "url"))
    if q and q.get("text") and q.get("credit") and q.get("url"):
        out["quote"] = q
    g = [_pick(x, ("text", "source")) for x in c.get("good_to_know") or []]
    g = [x for x in g if x and x.get("text")]
    if g:
        out["good_to_know"] = g
    sp = [_pick(x, ("label", "source")) for x in c.get("small_print") or []]
    sp = [x for x in sp if x and x.get("label") and x.get("source")]
    if sp:
        out["small_print"] = sp
    if not out:
        return None
    # Never past the table's limit: the photo strip goes first, then the menus list.
    for k in ("photos", "menu_urls"):
        if len(json.dumps(out, ensure_ascii=False).encode()) <= MAX_CARD:
            break
        out.pop(k, None)
    return out if len(json.dumps(out, ensure_ascii=False).encode()) <= MAX_CARD else None


def cards_path(args: list[str]) -> Path:
    return Path(args[0]) if args else Path(os.environ.get("PINKY_CARDS", OUT / "cards.jsonl"))


def rows(path: Path) -> list[list]:
    built = date.fromtimestamp(path.stat().st_mtime).isoformat()
    out = []
    with io.open(path, encoding="utf-8") as f:
        for line in f:
            c = json.loads(line)
            card = card_for(c)
            if card and c.get("place_id"):
                out.append([c["place_id"], card, built])
    return out


def estimate(path: Path) -> None:
    rs = rows(path)
    data = sum(len(json.dumps(r[1], ensure_ascii=False).encode()) for r in rs)
    # Postgres: ~24 B tuple header + ~8 B alignment per row; jsonb a bit larger than its JSON
    # (cards over ~2 KB are TOASTed and compressed, so this errs high); a btree index on a
    # 24-char text key ~60 B a row.
    heap = data * 1.1 + len(rs) * 45
    idx = len(rs) * 60
    print(f"{len(rs)} rows; ~{data / len(rs) if rs else 0:.0f} B of card a row; "
          f"~{(heap + idx) / 1e6:.1f} MB in Postgres (heap {heap / 1e6:.1f} MB + pkey {idx / 1e6:.1f} MB)")


def app_env() -> dict[str, str]:
    env = {}
    for line in io.open(APP_ENV, encoding="utf-8"):
        if "=" in line and not line.startswith("#"):
            k, v = line.strip().split("=", 1)
            env[k] = v
    return env


def post(url: str, key: str, body: dict) -> int:
    req = urllib.request.Request(url, data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
                                 headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                return int(json.load(r))
        except urllib.error.HTTPError as e:
            if attempt == 3:
                raise RuntimeError(e.read().decode("utf-8", "replace")) from e
        except urllib.error.URLError:
            if attempt == 3:
                raise
        time.sleep(2 * (attempt + 1))
    return 0


def upload(path: Path) -> None:
    env = app_env()
    url = env["EXPO_PUBLIC_SUPABASE_URL"].rstrip("/") + "/rest/v1/rpc/load_poi_details"
    key = env["EXPO_PUBLIC_SUPABASE_KEY"]
    secret = io.open(SECRET, encoding="utf-8").read().strip()
    rs, total = rows(path), 0
    for i in range(0, len(rs), BATCH):
        total += post(url, key, {"secret": secret, "rows": rs[i:i + BATCH]})
        print(f"{total} of {len(rs)} rows", file=sys.stderr, end="\r")
    print(f"\n{total} rows upserted; now run: {DISARM}  and delete {SECRET}", file=sys.stderr)


def main() -> None:
    cmd, args = sys.argv[1:2], sys.argv[2:]
    if cmd == ["secret"]:
        s = secrets.token_urlsafe(32)
        io.open(SECRET, "w", encoding="utf-8").write(s)
        print(ARM.format(hashlib.sha256(s.encode()).hexdigest()))
    elif cmd == ["estimate"]:
        estimate(cards_path(args))
    elif cmd == ["upload"]:
        upload(cards_path(args))
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
