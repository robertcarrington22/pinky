"""After a web run: list raw-store pages and stored subpages the fetcher's rules now refuse
(platforms, Google, logins, carts, password walls; web._fetchable).

    python rawcheck.py            # list only
    python rawcheck.py --apply    # delete those raw rows and strip those subpages (needs Robert's OK)

Then re-run summarize, coverage and qa."""
import collections
import json
import sqlite3
import sys

import web
from core import DB_PATH, host_of


def main() -> None:
    apply = "--apply" in sys.argv
    raw = sqlite3.connect(str(web.RAW_DB), timeout=60)
    bad = [r for r in raw.execute("select url, site, kind, length(body) from raw") if not web._fetchable(r[0])]
    by_host = collections.Counter(host_of(u) for u, *_ in bad)
    print(f"raw pages the fetcher would now refuse: {len(bad)} ({sum(r[3] or 0 for r in bad) // 1024} KB)")
    for h, n in by_host.most_common(15):
        print(f"  {n:4}  {h}")
    for u, site, kind, size in bad:
        print(f"  {kind:8} {u[:100]}  <- {site}")

    db = sqlite3.connect(str(DB_PATH), timeout=60)
    fix = []
    for url, ex in db.execute("select url, extract from web_sites where extract like '%subpages%'"):
        try:
            j = json.loads(ex)
        except ValueError:
            continue
        subs = j.get("subpages") or {}
        drop = [k for k, v in subs.items() if isinstance(v, dict) and v.get("url") and not web._fetchable(v["url"])]
        if drop:
            fix.append((url, j, drop))
    print(f"\nsites whose stored subpages the fetcher would now refuse: {len(fix)}")
    for url, j, drop in fix:
        subs = j["subpages"]
        print(f"  {url}: " + ", ".join(k + " " + subs[k]["url"][:70] for k in drop))

    if apply:
        with raw:
            raw.executemany("delete from raw where url=?", [(r[0],) for r in bad])
        with db:
            for url, j, drop in fix:
                for k in drop:
                    del j["subpages"][k]
                db.execute("update web_sites set extract=? where url=?", (json.dumps(j, ensure_ascii=False), url))
        print(f"\ndeleted {len(bad)} raw pages; stripped subpages from {len(fix)} sites. Re-run summarize, coverage, qa.")


if __name__ == "__main__":
    main()
