"""Build Places' neighborhood map: the names New Yorkers actually use, with real edges.

Inputs (fetched into scripts/neighborhoods/raw/ if missing, gitignored):
  - NYC 2020 Neighborhood Tabulation Areas, NYC Planning via NYC Open Data (9nt8-h7nd),
    public domain: 262 official polygons. They keep names on the right side of rivers
    and borough lines.
  - OpenStreetMap place=neighbourhood|suburb|quarter points for NYC (ODbL): the
    colloquial names ("Little Italy", "NoHo", "Two Bridges", "Meatpacking District").

Method: each borough's residential land (NTA type 0) is split among the colloquial
names in that borough by nearest point (a Voronoi diagram clipped to the borough), so
names never cross a river or borough line. Parks, airports and cemeteries keep their
own cleaned-up NTA names.

Each name also gets a parent area for the zoomed-out map (Alphabet City and East Village
-> "East Village"; Nolita, SoHo, Little Italy -> "SoHo"): the residential NTA it mostly
sits in, named the way people say it (see area_name and AREA_NAME).

Outputs:
  - app/src/lib/neighborhoods.data.ts  simplified polygons + parent area for the app
  - supabase/seed/neighborhoods.sql    full-detail polygons for the `neighborhoods` table
  - scripts/neighborhoods/out/neighborhoods.geojson  the same, for upload.py

    pip install shapely
    python scripts/neighborhoods/build.py
"""

import io
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

from shapely.geometry import MultiPoint, Point, mapping, shape
from shapely.ops import unary_union, voronoi_diagram
from shapely.prepared import prep

HERE = Path(__file__).parent
ROOT = HERE.parent.parent
RAW = HERE / "raw"
NTA_URL = "https://data.cityofnewyork.us/api/geospatial/9nt8-h7nd?method=export&format=GeoJSON"
OVERPASS = "https://overpass-api.de/api/interpreter"
OSM_QUERY = '[out:json][timeout:60];(node["place"~"^(neighbourhood|suburb|quarter)$"](40.477,-74.26,40.918,-73.70););out body;'

BOROUGHS = {"Manhattan", "Brooklyn", "Queens", "Bronx", "The Bronx", "Staten Island"}
# Names OSM lacks, or that we want placed explicitly: (name, lat, lng)
EXTRA = [("Nolita", 40.7230, -73.9955)]
# OSM labels too small or obscure to be how people name a block (they'd steal its streets).
DROP = {
    "University Village", "Washington Square Village",  # NYU housing complexes
    "Lower Manhattan",  # umbrella term; would swallow FiDi, Tribeca, Seaport
    "Whitehall", "Nolan Park",  # a ferry terminal and a corner of Governors Island
    "Steinway",  # the factory district; people say Astoria
}
# OSM points that sit off-center and hand their streets to a neighbor: (lat, lng)
MOVE = {"Carroll Gardens": (40.6795, -73.9991)}
# Area names for NTAs whose first name isn't how people say the bigger area.
AREA_NAME = {
    "Chelsea-Hudson Yards": "Chelsea",
    "East Midtown-Turtle Bay": "Midtown East",
    "Murray Hill-Kips Bay": "Murray Hill",
    "Manhattanville-West Harlem": "West Harlem",
    "Downtown Brooklyn-DUMBO-Boerum Hill": "Downtown Brooklyn",
}
# How people say it.
DISPLAY = {
    "Bedford-Stuyvesant": "Bed-Stuy",
    "Dumbo": "DUMBO",
    "Meatpacking District": "Meatpacking",
    "Prospect-Lefferts Gardens": "Prospect Lefferts Gardens",
    # City planning names for parks and islands -> what's on the sign.
    "The Battery-Governors Island-Ellis Island-Liberty Island": "The Battery",
    "Barren Island-Floyd Bennett Field": "Floyd Bennett Field",
    "Ferry Point Park-St. Raymond Cemetery": "Ferry Point Park",
    "Flushing Meadows-Corona Park": "Flushing Meadows",
    "Highland Park-Cypress Hills Cemeteries": "Highland Park",
    "Jacob Riis Park-Fort Tilden-Breezy Point Tip": "Jacob Riis Park",
    "Marine Park-Plumb Island": "Marine Park",
    "Yankee Stadium-Macombs Dam Park": "Yankee Stadium",
    "John F. Kennedy International Airport": "JFK Airport",
    "Columbia Street Waterfront District": "Columbia Waterfront",
}


def fetch(path: Path, url: str, data: bytes | None = None) -> None:
    if path.exists():
        return
    RAW.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, data=data, headers={"User-Agent": "places-build/0.1"})
    with urllib.request.urlopen(req, timeout=120) as r:
        path.write_bytes(r.read())


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def display(n: str) -> str:
    n = DISPLAY.get(n, n)
    return re.sub(r"^Saint ", "St. ", n)


def clean_nta_name(n: str) -> str:
    n = re.sub(r"\s*\(.*?\)", "", n)  # "Bedford-Stuyvesant (West)" -> "Bedford-Stuyvesant"
    return display(n)


def area_name(nta_name: str, names: set[str]) -> str:
    """The bigger area an NTA belongs to: "SoHo-Little Italy-Hudson Square" -> "SoHo",
    "Upper East Side-Yorkville" -> "Upper East Side", "Bedford-Stuyvesant (West)" -> "Bed-Stuy".
    The whole name if it's a neighborhood, else its first hyphenated part that is."""
    if nta_name in AREA_NAME:
        return AREA_NAME[nta_name]
    base = re.sub(r"\s*\(.*?\)", "", nta_name)
    for part in [base, *base.split("-")]:
        if display(part.strip()) in names:
            return display(part.strip())
    return display(base.split("-")[0].strip())


def main() -> None:
    nta_path, osm_path = RAW / "nta2020.geojson", RAW / "osm_neighbourhoods.json"
    fetch(nta_path, NTA_URL)
    fetch(osm_path, OVERPASS, ("data=" + urllib.parse.quote(OSM_QUERY)).encode())

    ntas = []
    for f in json.load(io.open(nta_path, encoding="utf-8"))["features"]:
        p = f["properties"]
        ntas.append({"code": p["nta2020"], "name": p["ntaname"], "borough": p["boroname"], "type": p["ntatype"], "geom": shape(f["geometry"]).buffer(0)})

    points: list[tuple[str, Point]] = []

    # The same name can be two places (Chelsea in Manhattan and on Staten Island, Murray
    # Hill in Manhattan and Queens): only a repeat within ~1.5 km is a duplicate.
    def dup(name: str, pt: Point) -> bool:
        return any(n == name and p.distance(pt) < 0.015 for n, p in points)

    for e in json.load(io.open(osm_path, encoding="utf-8"))["elements"]:
        name = (e.get("tags") or {}).get("name")
        if not name or name in BOROUGHS or name in DROP:
            continue
        lat, lng = MOVE.get(name, (e["lat"], e["lon"]))
        if not dup(name, Point(lng, lat)):
            points.append((name, Point(lng, lat)))
    for name, lat, lng in EXTRA:
        if not dup(name, Point(lng, lat)):
            points.append((name, Point(lng, lat)))

    cells = []  # (name, borough, center Point, geometry, area or None until assigned)
    # Parks, airports, cemeteries and the like keep their own names ("Central Park") and
    # are their own area.
    for nta in ntas:
        if nta["type"] != "0":
            name = clean_nta_name(nta["name"])
            cells.append((name, nta["borough"], nta["geom"].representative_point(), nta["geom"], name))

    # Everywhere else, each borough's land is split among the names in it by nearest
    # point. Splitting per borough (not per NTA) means a name point sitting just over an
    # NTA line still claims its streets, while names never cross a river or borough line.
    for borough in sorted({n["borough"] for n in ntas}):
        land = unary_union([n["geom"] for n in ntas if n["borough"] == borough and n["type"] == "0"])
        near_land = prep(land.buffer(0.002))  # build once: buffering a borough is slow
        mine = [(n, pt) for n, pt in points if near_land.contains(pt)]
        if not mine:
            continue
        regions = voronoi_diagram(MultiPoint([pt for _, pt in mine]), envelope=land.envelope.buffer(0.02))
        for region in regions.geoms:
            owner = next(((n, pt) for n, pt in mine if region.contains(pt)), None)
            if owner is None:
                continue
            part = region.intersection(land)
            if not part.is_empty and part.area > 1e-8:
                cells.append((display(owner[0]), borough, owner[1], part, None))

    # A name can only appear once; if two NTAs produced it, merge the pieces.
    merged: dict[str, list] = {}
    for name, borough, center, geom, area in cells:
        key = f"{slug(name)}-{slug(borough)}"
        if key in merged:
            merged[key][3] = unary_union([merged[key][3], geom])
        else:
            merged[key] = [name, borough, center, geom, area]

    # Parent areas: residential NTAs grouped by the name people use for them, then each
    # neighborhood joins the area it mostly overlaps.
    names_by_borough: dict[str, set[str]] = {}
    for name, borough, *_ in merged.values():
        names_by_borough.setdefault(borough, set()).add(name)
    groups: dict[tuple[str, str], list] = {}
    for nta in ntas:
        if nta["type"] == "0":
            key = (nta["borough"], area_name(nta["name"], names_by_borough.get(nta["borough"], set())))
            groups.setdefault(key, []).append(nta["geom"])
    area_geoms = {k: unary_union(v) for k, v in groups.items()}
    for row in merged.values():
        if row[4] is None and (row[1], row[0]) in area_geoms:
            row[4] = row[0]  # Clinton Hill belongs to Clinton Hill, wherever its edges wander
        elif row[4] is None:
            mine = [(k, g) for k, g in area_geoms.items() if k[0] == row[1]]
            row[4] = max(mine, key=lambda kg: kg[1].intersection(row[3]).area)[0][1]
    by_area: dict[str, list[str]] = {}
    for name, borough, _c, _g, area in merged.values():
        by_area.setdefault(f"{area} ({borough})", []).append(name)
    for a, ns in sorted(by_area.items()):
        if len(ns) > 1:
            print(f"  {a}: {', '.join(sorted(ns))}")

    write_app(merged)
    write_sql(merged)
    write_geojson(merged)
    print(f"{len(merged)} neighborhoods from {len(ntas)} NTAs and {len(points)} named points")


def rings_of(geom) -> list:
    polys = [geom] if geom.geom_type == "Polygon" else [g for g in getattr(geom, "geoms", []) if g.geom_type == "Polygon"]
    out = []
    for poly in polys:
        if poly.area < 1e-8:
            continue
        # Exterior ring only: holes in NYC NTAs are tiny, and a point in a hole falls back to nearest.
        out.append([round(v, 5) for xy in poly.exterior.coords for v in xy])
    return out


def write_app(merged: dict) -> None:
    rows = []
    for key, (name, borough, center, geom, area) in sorted(merged.items()):
        simple = geom.simplify(0.00012, preserve_topology=True)
        rows.append([key, name, borough, round(center.y, 5), round(center.x, 5), rings_of(simple), area])
    body = json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
    out = ROOT / "app" / "src" / "lib" / "neighborhoods.data.ts"
    io.open(out, "w", encoding="utf-8", newline="\n").write(
        "// Generated by scripts/neighborhoods/build.py. Do not edit by hand.\n"
        "// Sources: NYC 2020 NTAs (NYC Planning, public domain) and OpenStreetMap neighbourhood\n"
        "// names (© OpenStreetMap contributors, ODbL). Rows: [id, name, borough, lat, lng, rings, area]\n"
        "// where each ring is a flat [lng, lat, lng, lat, ...] list and area is the bigger\n"
        "// neighborhood it belongs to (East Village for Alphabet City).\n"
        "export const NEIGHBORHOOD_ROWS: [string, string, string, number, number, number[][], string][] = "
        + body
        + ";\n"
    )
    print(f"wrote {out} ({out.stat().st_size // 1024} KB)")


def write_sql(merged: dict) -> None:
    out = ROOT / "supabase" / "seed" / "neighborhoods.sql"
    out.parent.mkdir(parents=True, exist_ok=True)
    with io.open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write("-- Generated by scripts/neighborhoods/build.py. Re-runnable.\n")
        f.write("insert into neighborhoods (nta_code, name, borough, geom) values\n")
        vals = []
        for key, (name, borough, _center, geom, _area) in sorted(merged.items()):
            gj = json.dumps(mapping(geom.buffer(0)))
            vals.append(
                "  (%s, %s, %s, st_multi(st_setsrid(st_geomfromgeojson(%s), 4326))::geography)"
                % tuple("'" + v.replace("'", "''") + "'" for v in (key, name, borough, gj))
            )
        f.write(",\n".join(vals))
        f.write("\non conflict (nta_code) do update set name = excluded.name, borough = excluded.borough, geom = excluded.geom;\n")
    print(f"wrote {out} ({out.stat().st_size // 1024} KB)")


def write_geojson(merged: dict) -> None:
    """Full-detail shapes for scripts/neighborhoods/upload.py."""
    out = HERE / "out" / "neighborhoods.geojson"
    out.parent.mkdir(parents=True, exist_ok=True)
    feats = [
        {"type": "Feature", "properties": {"id": key, "name": name, "borough": borough}, "geometry": mapping(geom.buffer(0))}
        for key, (name, borough, _c, geom, _a) in sorted(merged.items())
    ]
    io.open(out, "w", encoding="utf-8").write(json.dumps({"type": "FeatureCollection", "features": feats}))


if __name__ == "__main__":
    main()
