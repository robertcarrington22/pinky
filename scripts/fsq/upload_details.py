"""Upload place details (scripts/fsq/out/details_nyc.csv) and OSM facts (scripts/osm/out/osm_nyc.csv)
into the live database, through a temporary RPC guarded by a one-time secret (only its sha256 is
stored), the same way upload_pois.py loaded the directory. No service key needed.

    python scripts/fsq/upload_details.py secret            # make a secret, print its hash
    # run step 1 of scripts/fsq/details_loader.sql with that hash
    python scripts/fsq/upload_details.py upload details    # only rows for places in the directory
    python scripts/fsq/upload_details.py upload osm
    # run steps 2 and 3 of details_loader.sql
"""

import csv
import hashlib
import io
import json
import secrets
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
ROOT = HERE.parent.parent
SECRET = HERE / ".loader_secret"
APP_ENV = ROOT / "app" / ".env.example"
FILES = {"details": HERE / "out" / "details_nyc.csv", "osm": ROOT / "scripts" / "osm" / "out" / "osm_nyc.csv"}
BATCH = 3000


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


def upload(which: str, keep: set[str] | None) -> None:
    env = app_env()
    url = env["EXPO_PUBLIC_SUPABASE_URL"].rstrip("/") + "/rest/v1/rpc/load_details_stage"
    key = env["EXPO_PUBLIC_SUPABASE_KEY"]
    secret = io.open(SECRET, encoding="utf-8").read().strip()
    rows = []
    with io.open(FILES[which], encoding="utf-8") as f:
        r = csv.reader(f)
        next(r)
        for row in r:
            if keep is not None and row[0] not in keep:
                continue
            rows.append(row)
    total = 0
    for i in range(0, len(rows), BATCH):
        total += post(url, key, {"secret": secret, "which": which, "rows": rows[i:i + BATCH]})
        print(f"{which}: {total} / {len(rows)}", end="\r", flush=True)
    print(f"\n{which}: {total} staged")


def main() -> None:
    if sys.argv[1:2] == ["secret"]:
        s = secrets.token_urlsafe(32)
        io.open(SECRET, "w", encoding="utf-8").write(s)
        print(hashlib.sha256(s.encode()).hexdigest())
    elif sys.argv[1:2] == ["upload"]:
        which = sys.argv[2]
        keep = None
        if which == "details" and len(sys.argv) > 3:  # a directory CSV (id first): only those ids
            with io.open(sys.argv[3], encoding="utf-8") as f:
                keep = {row[0] for row in csv.reader(f)}
        upload(which, keep)
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
