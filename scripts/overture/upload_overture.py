"""Upload Overture websites and Instagram handles (scripts/overture/out/overture_nyc.csv) to a
temporary stage table through an RPC guarded by a one-time secret (only its sha256 is stored),
like scripts/fsq/upload_details.py. No service key needed.

    python scripts/overture/upload_overture.py secret     # make a secret, print its hash
    # run step 1 of scripts/overture/loader.sql with that hash
    python scripts/overture/upload_overture.py upload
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
ROOT = HERE.parent.parent
SECRET = HERE / ".loader_secret"
APP_ENV = ROOT / "app" / ".env.example"
CSV = HERE / "out" / "overture_nyc.csv"
BATCH = 4000
MIN_CONFIDENCE = 0.5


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
    url = env["EXPO_PUBLIC_SUPABASE_URL"].rstrip("/") + "/rest/v1/rpc/load_overture_stage"
    key = env["EXPO_PUBLIC_SUPABASE_KEY"]
    secret = io.open(SECRET, encoding="utf-8").read().strip()
    rows, total = [], 0
    for r in csv.DictReader(io.open(CSV, encoding="utf-8")):
        if not (r["website"] or r["instagram"]) or float(r["confidence"] or 0) < MIN_CONFIDENCE:
            continue
        rows.append([r["name"], r["lat"], r["lng"], r["website"], r["instagram"], r["confidence"]])
        if len(rows) == BATCH:
            total += post(url, key, {"secret": secret, "rows": rows})
            rows = []
            print(f"{total} rows", file=sys.stderr, end="\r")
    if rows:
        total += post(url, key, {"secret": secret, "rows": rows})
    print(f"\n{total} rows uploaded", file=sys.stderr)


def main() -> None:
    if sys.argv[1:] == ["secret"]:
        s = secrets.token_urlsafe(32)
        io.open(SECRET, "w", encoding="utf-8").write(s)
        print(hashlib.sha256(s.encode()).hexdigest())
    elif sys.argv[1:] == ["upload"]:
        upload()
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
