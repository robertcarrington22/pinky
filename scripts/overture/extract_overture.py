"""Websites, Instagram handles and phones for NYC places from Overture Maps (places theme,
CDLA-Permissive-2.0: credit "Overture Maps Foundation"). Pinky's directory often has no website
for small places (Robert, Oct 22, 2026: "try harder to get website listed on the card"); place_details
falls back to these by name and spot.

    python scripts/overture/extract_overture.py            # -> scripts/overture/out/overture_nyc.csv

Reads the public parquet straight from S3 with DuckDB (no account). Only places with a website,
an Instagram or a phone are kept.
"""

import csv
import io
import re
import sys
from pathlib import Path

import duckdb

RELEASE = "2026-10-21.0"
# The five boroughs, generously.
BBOX = (-74.27, 40.49, -73.68, 40.92)
OUT = Path(__file__).parent / "out" / "overture_nyc.csv"
IG = re.compile(r"instagram\.com/([A-Za-z0-9._]{1,30})/?(?:[?#].*)?$", re.I)


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2';")
    x0, y0, x1, y1 = BBOX
    q = f"""
      select id, names.primary as name,
             st_y(geometry) as lat, st_x(geometry) as lng,
             websites, socials, phones, confidence
      from read_parquet('s3://overturemaps-us-west-2/release/{RELEASE}/theme=places/type=place/*', hive_partitioning=1)
      where bbox.xmin >= {x0} and bbox.xmax <= {x1} and bbox.ymin >= {y0} and bbox.ymax <= {y1}
        and names.primary is not null
        and (len(websites) > 0 or len(socials) > 0 or len(phones) > 0)
    """
    con.execute("INSTALL spatial; LOAD spatial;")
    rows = con.execute(q).fetchall()
    kept = 0
    with io.open(OUT, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "name", "lat", "lng", "website", "instagram", "phone", "confidence"])
        for (oid, name, lat, lng, websites, socials, phones, conf) in rows:
            site = next((u for u in (websites or []) if u and "instagram.com" not in u.lower()), "") or ""
            ig = ""
            for u in (socials or []) + (websites or []):
                m = u and IG.search(u)
                if m and m.group(1).lower() not in ("p", "explore", "accounts", "reel", "stories"):
                    ig = m.group(1).lower()
                    break
            phone = next((ph for ph in (phones or []) if ph), "") or ""
            if not (site or ig or phone):
                continue
            w.writerow([oid, name[:120], f"{lat:.6f}", f"{lng:.6f}", site[:300], ig, phone[:40], f"{conf or 0:.2f}"])
            kept += 1
    print(f"{len(rows)} read, {kept} kept -> {OUT}", file=sys.stderr)


if __name__ == "__main__":
    main()
