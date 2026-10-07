"""Load scripts/neighborhoods/out/neighborhoods.geojson into the `neighborhoods` table.

Same pattern as scripts/fsq/upload_pois.py: a temporary RPC `load_neighborhoods`
guarded by a one-time secret whose sha256 is the only thing stored in the database;
drop the function and the hash after the load.

    python scripts/neighborhoods/upload.py secret   # create a secret, print its hash
    python scripts/neighborhoods/upload.py upload   # send the shapes in batches
"""

import hashlib
import io
import json
import secrets
import sys
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
GEOJSON = HERE / "out" / "neighborhoods.geojson"
SECRET = HERE / ".loader_secret"
APP_ENV = HERE.parent.parent / "app" / ".env.example"
BATCH = 25  # shapes are large; keep requests small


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


def upload() -> None:
    env = app_env()
    url = env["EXPO_PUBLIC_SUPABASE_URL"] + "/rest/v1/rpc/load_neighborhoods"
    key = env["EXPO_PUBLIC_SUPABASE_KEY"]
    secret = io.open(SECRET, encoding="utf-8").read().strip()
    feats = json.load(io.open(GEOJSON, encoding="utf-8"))["features"]
    rows = [[f["properties"]["id"], f["properties"]["name"], f["properties"]["borough"], f["geometry"]] for f in feats]
    total = 0
    for i in range(0, len(rows), BATCH):
        body = json.dumps({"secret": secret, "rows": rows[i : i + BATCH]}).encode()
        req = urllib.request.Request(url, data=body, headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                total += int(json.load(r))
        except urllib.error.HTTPError as e:
            sys.exit(f"HTTP {e.code}: {e.read()[:300]!r}")
        print(f"  {total} loaded", flush=True)
    print(f"Done: {total} neighborhoods")


if __name__ == "__main__":
    {"secret": make_secret, "upload": upload}[sys.argv[1]]()
