"""Extract NYC places from the Foursquare Open Source Places dataset (Apache-2.0).

The dataset is gated on Hugging Face: sign in, accept the terms at
https://huggingface.co/datasets/foursquare/fsq-os-places, create a read token at
https://huggingface.co/settings/tokens, and put it in HF_TOKEN (env var or the
gitignored file scripts/fsq/.env as HF_TOKEN=hf_...).

    pip install duckdb
    python scripts/fsq/extract_nyc.py            # latest release
    python scripts/fsq/extract_nyc.py 2026-09-09 # a specific release

DuckDB reads the remote parquet with a bounding-box filter, so only NYC row
groups come down. Output: scripts/fsq/out/pois_nyc.csv, columns matching the
`pois` table (id, name, category, lat, lng, address), ready for load_pois.sql.
"""

import csv
import io
import os
import sys
from pathlib import Path

import duckdb

HERE = Path(__file__).parent
OUT = HERE / "out" / "pois_nyc.csv"

# The five boroughs, generously.
BBOX = dict(min_lat=40.477, max_lat=40.918, min_lng=-74.260, max_lng=-73.700)


def token() -> str:
    tok = os.environ.get("HF_TOKEN")
    env = HERE / ".env"
    if not tok and env.exists():
        for line in io.open(env, encoding="utf-8"):
            if line.startswith("HF_TOKEN="):
                tok = line.split("=", 1)[1].strip()
    if not tok:
        sys.exit("HF_TOKEN is not set. See the docstring at the top of this file.")
    return tok


def category(labels: list[str] | None) -> str | None:
    """Map Foursquare category labels ("Dining and Drinking > Bar > Cocktail Bar") onto ours."""
    if not labels:
        return None
    text = " | ".join(labels)
    low = text.lower()
    if any(k in low for k in ("coffee", "café", "cafe", "tea room", "bubble tea")):
        return "coffee"
    if any(k in low for k in ("nightclub", "music venue", "concert hall", "jazz", "comedy club", "performing arts", "theater")):
        return "music"
    if "dining and drinking > bar" in low or any(k in low for k in ("brewery", "winery", " pub", "speakeasy", "lounge")):
        return "bar"
    if low.startswith("dining and drinking") or "| dining and drinking" in low:
        return "food"
    if any(k in low for k in ("museum", "art gallery")):
        return "museum"
    if any(k in low for k in ("scenic lookout", "observation deck", "lookout")):
        return "view"
    if any(k in low for k in ("> park", "garden", "plaza", "beach", "playground", "pier")):
        return "park"
    if low.startswith("retail") or "| retail" in low:
        return "shop"
    return None


def main() -> None:
    release = sys.argv[1] if len(sys.argv) > 1 else None
    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs;")
    con.execute(f"CREATE SECRET hf (TYPE huggingface, TOKEN '{token()}')")

    base = "hf://datasets/foursquare/fsq-os-places/release"
    if release is None:
        # Releases are dt=YYYY-MM-DD folders; take the newest.
        rows = con.execute(f"SELECT file FROM glob('{base}/dt=*/places/parquet/*.parquet')").fetchall()
        release = max(r[0].split("dt=")[1].split("/")[0] for r in rows)
    print(f"Release {release}", flush=True)

    q = f"""
      SELECT fsq_place_id, name, latitude, longitude,
             address,
             fsq_category_labels
      FROM read_parquet('{base}/dt={release}/places/parquet/*.parquet')
      WHERE latitude BETWEEN {BBOX['min_lat']} AND {BBOX['max_lat']}
        AND longitude BETWEEN {BBOX['min_lng']} AND {BBOX['max_lng']}
        AND date_closed IS NULL
        AND name IS NOT NULL
    """
    kept = skipped = 0
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with io.open(OUT, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "name", "category", "lat", "lng", "address"])
        cur = con.execute(q)
        while batch := cur.fetchmany(50_000):
            for fsq_id, name, lat, lng, address, labels in batch:
                cat = category(labels)
                if cat is None:
                    skipped += 1
                    continue
                w.writerow([fsq_id, name.strip(), cat, f"{lat:.6f}", f"{lng:.6f}", (address or "").strip()])
                kept += 1
            print(f"  {kept:,} kept, {skipped:,} skipped", flush=True)
    print(f"Wrote {OUT} ({kept:,} places)")


if __name__ == "__main__":
    main()
