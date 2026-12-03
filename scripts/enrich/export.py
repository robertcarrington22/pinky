"""Stage `export`: download the directory places worth enriching (tier >= 2, open) into the local
`places` table, through the temporary secret-guarded RPC in export.sql.

    python scripts/enrich/run.py export --secret   # make a one-time secret, print its sha256
    # run steps 1-2 of export.sql with that hash
    python scripts/enrich/run.py export            # download (resumes from the last id)
    # run step 4 of export.sql (teardown)
"""

from __future__ import annotations

import hashlib
import io
import json
import secrets
import urllib.request

from core import HERE, ROOT, STOP, Progress, Run, connect, log, now_iso

SECRET = HERE / ".export_secret"
APP_ENV = ROOT / "app" / ".env.example"
PAGE = 5000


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


def rpc(url: str, key: str, body: dict) -> list:
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={
        "apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            msg = e.read().decode("utf-8", "replace")
            if e.code < 500 or attempt == 3:
                raise RuntimeError(f"{e.code} {msg}") from e
        except urllib.error.URLError:
            if attempt == 3:
                raise
    return []


def run(args) -> None:
    if args.secret:
        make_secret()
        return
    env = app_env()
    url = env["EXPO_PUBLIC_SUPABASE_URL"].rstrip("/") + "/rest/v1/rpc/export_pois_for_enrich"
    key = env["EXPO_PUBLIC_SUPABASE_KEY"]
    secret = io.open(SECRET, encoding="utf-8").read().strip()
    db = connect()
    with Run(db, "export", {"restart": args.restart}) as run_:
        if args.restart:
            db.execute("delete from places")
        after = db.execute("select max(id) from places").fetchone()[0] or ""
        prog = Progress("export", 134_000, every=15)
        prog.done = db.execute("select count(*) from places").fetchone()[0]
        t = now_iso()
        while not STOP.is_set():
            rows = rpc(url, key, {"secret": secret, "after_id": after, "lim": PAGE})
            if not rows:
                break
            db.execute("begin immediate")
            db.executemany("insert or replace into places values (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                           [(r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9], r[10], r[11], r[12], t) for r in rows])
            db.execute("commit")
            after = rows[-1][0]
            prog.tick(len(rows))
        n = db.execute("select count(*) from places").fetchone()[0]
        by = dict(db.execute("select tier, count(*) from places group by tier").fetchall())
        run_.note = f"{n} places, by tier {by}"
        log(f"[export] {n} places locally, by tier {by}")
