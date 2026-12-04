"""OpenStreetMap facts for NYC food and drink places: hours, outdoor seating and the like.

Robert (Oct 19, 2026): no money on data for now; "could we try and use open street map to fill in
place facts?" OSM knows about a fifth as many places as Foursquare, but for those it often has
opening hours (docs/PLACE_DATA.md has the numbers). Data © OpenStreetMap contributors (ODbL): it
goes in its own table (osm_places), matched to our places at read time, never copied into ours.

    python scripts/osm/extract_osm.py        # Overpass -> scripts/osm/out/osm_nyc.csv

Output columns: osm_id, name, lat, lng, cuisine, hours, website, phone, outdoor, takeaway,
wheelchair, vegetarian, vegan (yes/no/only/limited or empty).
"""

import csv
import io
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
OUT = HERE / "out" / "osm_nyc.csv"
BBOX = "40.477,-74.26,40.918,-73.70"  # the five boroughs, generously (same box as the directory)
AMENITIES = "restaurant|cafe|bar|pub|fast_food|ice_cream|biergarten|food_court"
MIRRORS = ["https://overpass.private.coffee/api/interpreter", "https://overpass-api.de/api/interpreter"]
UA = "Pinky-places/1.0 (robertcarrington22@gmail.com)"

QUERY = f"""[out:json][timeout:300];
nwr({BBOX})["amenity"~"^({AMENITIES})$"]["name"];
out center tags;"""


def fetch() -> dict:
    body = urllib.parse.urlencode({"data": QUERY}).encode()
    for url in MIRRORS:
        for attempt in range(3):
            try:
                req = urllib.request.Request(url, data=body, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=320) as r:
                    return json.load(r)
            except Exception as e:  # busy mirror: wait, retry, then the next one
                print(f"{url}: {e}", file=sys.stderr)
                time.sleep(10 * (attempt + 1))
    sys.exit("Overpass unavailable")


def yn(v: str | None) -> str:
    v = (v or "").strip().lower()
    return v if v in ("yes", "no", "only", "limited") else ""


def main() -> None:
    data = fetch()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    n = 0
    with io.open(OUT, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["osm_id", "name", "lat", "lng", "cuisine", "hours", "website", "phone", "outdoor", "takeaway", "wheelchair", "vegetarian", "vegan"])
        for e in data.get("elements", []):
            t = e.get("tags", {})
            lat = e.get("lat") or e.get("center", {}).get("lat")
            lng = e.get("lon") or e.get("center", {}).get("lon")
            if lat is None or lng is None or not t.get("name"):
                continue
            w.writerow([
                f"{e['type'][0]}{e['id']}", t["name"][:120], round(lat, 6), round(lng, 6),
                (t.get("cuisine") or "")[:80], (t.get("opening_hours") or "")[:255],
                (t.get("website") or t.get("contact:website") or "")[:300], (t.get("phone") or t.get("contact:phone") or "")[:40],
                yn(t.get("outdoor_seating")), yn(t.get("takeaway")), yn(t.get("wheelchair")),
                yn(t.get("diet:vegetarian")), yn(t.get("diet:vegan")),
            ])
            n += 1
    print(f"{n} places -> {OUT}")


if __name__ == "__main__":
    main()
