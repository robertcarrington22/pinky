"""Upload scripts/fsq/out/pois_nyc.csv into the `pois` table, in batches.

Uses a temporary RPC, public.load_pois, guarded by a one-time secret: the database
stores only its sha256. The RPC fills a staging table; loader.sql merges it into
`pois` and drops the RPC, the hash and the stage. No database password or service
key needed.

    python scripts/fsq/upload_pois.py secret   # create a secret, print its hash
    # run step 1 of loader.sql with that hash
    python scripts/fsq/upload_pois.py upload   # stream the CSV to the RPC
    # run steps 2 and 3 of loader.sql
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
CSV = HERE / "out" / "pois_nyc.csv"
SECRET = HERE / ".loader_secret"
APP_ENV = HERE.parent.parent / "app" / ".env.example"
BATCH = 2000


def app_env() -> dict[str, str]:
    env = {}
    for line in io.open(APP_ENV, encoding="utf-8"):
        if "=" in line and not line.startswith("#"):
            k, v = line.strip().split("=", 1)
            env[k] = v
    return env


def make_secret() -> None:
    s = secrets.token_urlsafe(32)
    io.open(SECRET, "w", encoding="utf-8").write(s)
    print(hashlib.sha256(s.encode()).hexdigest())


def post(url: str, key: str, body: dict) -> int:
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return int(json.load(r))
        except urllib.error.HTTPError as e:
            msg = e.read()[:300]
            if e.code < 500 or attempt == 3:
                sys.exit(f"HTTP {e.code}: {msg!r}")
        except urllib.error.URLError:
            if attempt == 3:
                raise
        time.sleep(2 ** attempt)
    return 0


def upload() -> None:
    env = app_env()
    url = env["EXPO_PUBLIC_SUPABASE_URL"] + "/rest/v1/rpc/load_pois"
    key = env["EXPO_PUBLIC_SUPABASE_KEY"]
    secret = io.open(SECRET, encoding="utf-8").read().strip()
    total = 0
    batch: list[list[str]] = []
    with io.open(CSV, encoding="utf-8", newline="") as f:
        rows = csv.reader(f)
        next(rows)
        for row in rows:
            batch.append(row)
            if len(batch) == BATCH:
                total += post(url, key, {"secret": secret, "rows": batch})
                batch = []
                print(f"  {total:,} loaded", flush=True)
        if batch:
            total += post(url, key, {"secret": secret, "rows": batch})
    print(f"Done: {total:,} rows")


if __name__ == "__main__":
    {"secret": make_secret, "upload": upload}[sys.argv[1]]()
