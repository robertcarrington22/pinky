"""How the enrichment run is doing, at a glance. Read-only; safe while a run is going.

    python scripts/enrich/status.py            # process, log progress, statuses, store sizes
    python scripts/enrich/status.py --log 10   # also the last 10 log lines
"""

from __future__ import annotations

import argparse
import os
import sqlite3
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).parent
OUT = HERE / "out"
LOGS = [OUT / "web-v2.log", OUT / "run.log"]
RAW_DB = Path(os.environ.get("PINKY_RAW_DB") or (Path.home() / "pinky-enrich" / "raw.sqlite"))


def mb(p: Path) -> str:
    try:
        return f"{p.stat().st_size / 1e6:,.0f} MB"
    except OSError:
        return "missing"


def processes() -> list[str]:
    if sys.platform != "win32":
        out = subprocess.run(["ps", "-eo", "pid,args"], capture_output=True, text=True).stdout
        return [ln.strip() for ln in out.splitlines() if "run.py" in ln and "status.py" not in ln]
    ps = ("Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | "
          "Where-Object { $_.CommandLine -match 'run.py' } | "
          "ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }")
    out = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, encoding="utf-8").stdout
    return [ln.strip() for ln in out.splitlines() if ln.strip()]


def tail(p: Path, n: int) -> list[str]:
    try:
        with open(p, "rb") as f:
            f.seek(max(0, f.seek(0, 2) - 64_000))
            return f.read().decode("utf-8", "replace").splitlines()[-n:]
    except OSError:
        return []


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--log", type=int, default=0, help="also print the last N log lines")
    a = ap.parse_args()

    procs = processes()
    print("process:", "RUNNING" if procs else "not running")
    for p in procs:
        print("  ", p[:160])

    for lp in LOGS:
        lines = tail(lp, max(a.log, 40))
        prog = [ln for ln in lines if "] status " in ln or "done" in ln.lower()]
        if lines:
            print(f"\nlog {lp.name}:")
            print("  ", (prog or lines)[-1][:400])
            for ln in lines[-a.log:] if a.log else []:
                print("    |", ln[:300])
            break

    db_path = OUT / "enrich.sqlite"
    print(f"\nstores: enrich.sqlite {mb(db_path)}, raw {mb(RAW_DB)} ({RAW_DB})")
    if not db_path.exists():
        return
    db = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, timeout=10)
    print("\nweb_sites by status:")
    for st, n in db.execute("select site_status, count(*) from web_sites group by 1 order by 2 desc"):
        print(f"   {st or '-':22} {n:>7,}")
    v2, cover, pdf = db.execute(
        "select sum(coalesce(json_extract(extract,'$.v'),1) >= 2), "
        "sum(json_extract(extract,'$.cover') is not null), "
        "sum(json_array_length(coalesce(json_extract(extract,'$.pdfs'),'[]')) > 0) from web_sites").fetchone()
    print(f"\nfull (v2) reads {v2 or 0:,} | with a cover image {cover or 0:,} | with a menu PDF {pdf or 0:,}")
    print("\nlast runs:")
    for row in db.execute("select stage, started_at, finished_at, status from runs order by rowid desc limit 5"):
        print("  ", " | ".join(str(x) for x in row))


if __name__ == "__main__":
    main()
