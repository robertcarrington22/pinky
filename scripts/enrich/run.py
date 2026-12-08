"""Pinky's data-enrichment machine: collect legally obtainable public facts for every place in
the directory, keep the raw data LOCAL (scripts/enrich/out/enrich.sqlite), and build a per-place
summary to choose what goes on place cards.

    python scripts/enrich/run.py <stage> [--limit N] [--tier 3] [--workers N] [--refresh-days D]

Stages, in the order `all` runs them:
    export      directory places (tier >= 2, open) via the temporary RPC in export.sql
    opendata    NYC Open Data / data.ny.gov bulk pulls, matched locally: DOHMH inspections
                (grade, cuisine, phone), SLA liquor licenses (full bar vs beer/wine), Dining Out
                NYC (outdoor seating), LPC landmarks + building database (year built, architect,
                historic district), scenic landmarks, NYC Parks properties
    wikidata    items with coordinates in NYC (SPARQL, by tiles), matched by name + distance;
                full entities for matches; then Wikipedia summaries (CC BY-SA, attributed)
    commons     Wikimedia Commons: P18 images of matched items, plus geosearch near notable
                parks, museums, views and landmarks (author, license, license URL)
    osm         OpenStreetMap via Overpass, by tiles (ODbL): hours, cuisine, diet, outdoor
                seating, wheelchair, reservation, wikidata, start_date...
    web         each place's own website (tier 3 first): robots.txt, 1 request at a time per
                host with a ~1 s gap, homepage + menu + about pages, JSON-LD, OpenGraph, links
                (--retry-unread --timeout 25: read the refused/slow sites again)
    summarize   place_summary (best of each field, with its source) -> out/place_summary.csv,
                .jsonl, and out/closed_candidates.csv
    coverage    % of places with each summary field, overall, by tier and by category
    qa          card QA (card_qa.py): each summary -> exactly what the card shows, after
                remove-only presentability checks -> place_card, out/cards.jsonl, out/card_qa.md

Every unit of work is logged in fetch_log, so re-running skips done work (resumable,
idempotent); --refresh-days D redoes rows older than D days. Ctrl-C stops gracefully after the
work in hand; restart with the same command. Progress goes to stdout and out/run.log.

Stdlib only (Python 3.12+). No venv needed.
"""

from __future__ import annotations

import argparse
import signal
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

from core import STOP, log  # noqa: E402

STAGES = ["export", "opendata", "wikidata", "commons", "osm", "web", "summarize", "coverage", "qa"]
MODULE = {"coverage": "summarize", "qa": "card_qa"}


def _sigint(signum, frame) -> None:
    if STOP.is_set():
        log("second Ctrl-C: exiting now")
        raise KeyboardInterrupt
    STOP.set()
    log("Ctrl-C: finishing the work in hand, then stopping (Ctrl-C again to force)")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("stage", choices=STAGES + ["all"])
    ap.add_argument("--limit", type=int, help="at most N places (web) / items for the per-item stages")
    ap.add_argument("--tier", type=int, choices=[2, 3], help="only places of this tier (default: tier 3 first, then 2)")
    ap.add_argument("--workers", type=int, default=16, help="web: global workers (12-24)")
    ap.add_argument("--refresh-days", type=float, help="redo work older than this many days")
    ap.add_argument("--only", help="opendata: comma list of datasets (dohmh,sla,dining,lpc,parks)")
    ap.add_argument("--secret", action="store_true", help="export: make the one-time secret and print its hash")
    ap.add_argument("--restart", action="store_true", help="export: clear local places first")
    ap.add_argument("--ids", help="web/summarize: comma list of place ids (testing)")
    ap.add_argument("--sample", type=int, help="web: a sample of N tier-3 places with websites, spread across categories")
    ap.add_argument("--retry-unread", action="store_true", help="web: only the sites the last run could not read "
                    "(refused, robots.txt, 429, timeout, error), once more under the same rules")
    ap.add_argument("--timeout", type=float, help="web: seconds per request (default 6)")
    args = ap.parse_args()
    signal.signal(signal.SIGINT, _sigint)

    stages = [s for s in STAGES if s not in ("export", "coverage", "qa")] + ["coverage", "qa"] if args.stage == "all" else [args.stage]
    t0 = time.time()
    for stage in stages:
        if STOP.is_set():
            break
        mod = __import__(MODULE.get(stage, stage))
        fn = getattr(mod, "coverage" if stage == "coverage" else "run")
        fn(args)
    log(f"finished {','.join(stages)} in {(time.time() - t0) / 60:.1f} min{' (interrupted)' if STOP.is_set() else ''}")


if __name__ == "__main__":
    main()
