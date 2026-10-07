"""Extract NYC places from the Foursquare Open Source Places dataset (Apache-2.0).

The dataset is gated on Hugging Face: sign in, accept the terms at
https://huggingface.co/datasets/foursquare/fsq-os-places, create a read token at
https://huggingface.co/settings/tokens, and put it in HF_TOKEN (env var or the
gitignored file scripts/fsq/.env as HF_TOKEN=hf_...).

    pip install duckdb
    python scripts/fsq/extract_nyc.py              # download (once) + classify
    python scripts/fsq/extract_nyc.py --download   # force a fresh download
    python scripts/fsq/extract_nyc.py --release 2026-09-09

DuckDB reads the remote parquet with a bounding-box filter, so only NYC row
groups come down; the raw rows are cached in out/nyc_raw.parquet so the
classifier can be re-run offline. Output: out/pois_nyc.csv with columns
matching the `pois` table (id, name, category, kind, lat, lng, address).

Each place gets a category (color, lens, bubbles) and a kind (icon): kinds and
their name keywords live in app/src/lib/kinds.ts, read here through node so the
app and the directory never disagree.
"""

import csv
import io
import json
import os
import re
import subprocess
import sys
import unicodedata
from collections import Counter
from pathlib import Path

import duckdb

HERE = Path(__file__).parent
APP = HERE.parent.parent / "app"
RAW = HERE / "out" / "nyc_raw.parquet"
OUT = HERE / "out" / "pois_nyc.csv"

# The five boroughs, generously.
BBOX = dict(min_lat=40.477, max_lat=40.918, min_lng=-74.260, max_lng=-73.700)

D = "Dining and Drinking"
R = f"{D} > Restaurant"
A = f"{R} > Asian Restaurant"
C = f"{D} > Cafe, Coffee, and Tea House"
F = "Retail > Food and Beverage Retail"
P = "Arts and Entertainment > Performing Arts Venue"
L = "Landmarks and Outdoors"

# Foursquare label (or label subtree) -> our kind. The longest matching prefix wins;
# None drops the label (errands nobody keeps a record of: car parts, phone stores...).
RULES: dict[str, str | None] = {
    D: "restaurant",
    R: "restaurant",
    f"{D} > Snack Place": "restaurant",
    f"{D} > Food Court": "restaurant",
    f"{D} > Cafeteria": "restaurant",
    f"{R} > Pizzeria": "pizza",
    f"{R} > Deli": "deli",
    f"{R} > Sandwich Spot": "deli",
    f"{R} > Burger Joint": "burger",
    f"{R} > Mexican Restaurant": "tacos",
    f"{A} > Japanese Restaurant": "sushi",
    f"{A} > Japanese Restaurant > Ramen Restaurant": "noodles",
    f"{A} > Japanese Restaurant > Udon Restaurant": "noodles",
    f"{A} > Japanese Restaurant > Soba Restaurant": "noodles",
    f"{A} > Noodle Restaurant": "noodles",
    f"{A} > Vietnamese Restaurant": "noodles",
    f"{A} > Chinese Restaurant": "chinese",
    f"{R} > Dumpling Restaurant": "chinese",
    f"{A} > Korean Restaurant > Korean BBQ Restaurant": "bbq",
    f"{R} > Seafood Restaurant": "seafood",
    f"{R} > Fish and Chips Shop": "seafood",
    f"{R} > Fried Chicken Joint": "chicken",
    f"{R} > Wings Joint": "chicken",
    f"{R} > BBQ Joint": "bbq",
    f"{R} > Steakhouse": "steak",
    f"{R} > Diner": "breakfast",
    f"{D} > Breakfast Spot": "breakfast",
    f"{R} > Vegan and Vegetarian Restaurant": "plant",
    f"{R} > Salad Restaurant": "plant",
    f"{R} > Hot Dog Joint": "street",
    f"{D} > Food Truck": "street",
    f"{D} > Food Stand": "street",
    f"{D} > Street Food Gathering": "street",
    f"{D} > Bakery": "bakery",
    f"{D} > Bagel Shop": "bagel",
    f"{D} > Dessert Shop": "dessert",
    f"{D} > Donut Shop": "dessert",
    f"{D} > Creperie": "dessert",
    f"{D} > Juice Bar": "juice",
    f"{D} > Smoothie Shop": "juice",
    C: "coffee",
    f"{C} > Tea Room": "tea",
    f"{C} > Bubble Tea Shop": "boba",
    f"{D} > Bar": "bar",
    f"{D} > Bar > Wine Bar": "winebar",
    f"{D} > Winery": "winebar",
    f"{D} > Bar > Karaoke Bar": "karaoke",
    f"{D} > Bar > Pub": "beer",
    f"{D} > Bar > Irish Pub": "beer",
    f"{D} > Bar > Beer Bar": "beer",
    f"{D} > Bar > Beer Garden": "beer",
    f"{D} > Brewery": "beer",
    f"{R} > Gastropub": "beer",
    # Shops
    "Retail": "shop",
    F: "grocery",
    f"{F} > Butcher": "butcher",
    f"{F} > Meat and Seafood Store": "butcher",
    f"{F} > Fish Market": "fishmarket",
    f"{F} > Cheese Store": "cheese",
    f"{F} > Liquor Store": "liquor",
    f"{F} > Wine Store": "liquor",
    f"{F} > Beer Store": "liquor",
    f"{F} > Candy Store": "sweets",
    f"{F} > Chocolate Store": "sweets",
    f"{F} > Farmers Market": "market",
    "Retail > Market": "market",
    "Retail > Flea Market": "market",
    "Retail > Convenience Store": "bodega",
    "Retail > Newsstand": "bodega",
    "Retail > Bookstore": "books",
    "Retail > Comic Book Store": "books",
    "Retail > Record Store": "records",
    "Retail > Music Store": "records",
    "Retail > Fashion Retail": "clothes",
    "Retail > Vintage and Thrift Store": "clothes",
    "Retail > Boutique": "clothes",
    "Retail > Flower Store": "flowers",
    "Retail > Garden Center": "plants",
    "Retail > Automotive Retail": None,
    "Retail > Construction Supplies Store": None,
    "Retail > Packaging Supply Store": None,
    "Retail > Medical Supply Store": None,
    "Retail > Office Supply Store": None,
    "Retail > Print Store": None,
    "Retail > Computers and Electronics Retail > Mobile Phone Store": None,
    "Retail > Pawn Shop": None,
    "Retail > Pharmacy": None,
    "Retail > Drugstore": None,
    "Retail > Eyecare Store": None,
    "Retail > Smoke Shop": None,
    "Retail > Vape Store": None,
    "Retail > Tobacco Store": None,
    "Retail > Warehouse or Wholesale Store": None,
    "Retail > Adult Store": None,
    "Retail > Furniture and Home Store > Carpet Store": None,
    "Retail > Furniture and Home Store > Mattress Store": None,
    "Retail > Furniture and Home Store > Home Appliance Store": None,
    # Going out
    P: "theater",
    f"{P} > Theater": "theater",
    f"{P} > Music Venue": "venue",
    f"{P} > Music Venue > Jazz and Blues Venue": "jazz",
    f"{P} > Concert Hall": "venue",
    "Arts and Entertainment > Comedy Club": "comedy",
    "Arts and Entertainment > Night Club": "club",
    "Arts and Entertainment > Movie Theater": "cinema",
    "Arts and Entertainment > Art Gallery": "gallery",
    "Arts and Entertainment > Public Art": "publicart",
    "Arts and Entertainment > Museum": "museum",
    "Arts and Entertainment > Exhibit": "museum",
    # Outdoors
    f"{L} > Park": "park",
    f"{L} > Park > Dog Park": "dogpark",
    f"{L} > Park > Playground": "playground",
    f"{L} > Plaza": "park",
    f"{L} > Pedestrian Plaza": "park",
    f"{L} > Other Great Outdoors": "park",
    f"{L} > Lake": "park",
    f"{L} > Garden": "garden",
    f"{L} > Sculpture Garden": "garden",
    f"{L} > Beach": "beach",
    f"{L} > Harbor or Marina": "waterfront",
    f"{L} > Hiking Trail": "trail",
    f"{L} > Bike Trail": "trail",
    f"{L} > Scenic Lookout": "view",
    f"{L} > Roof Deck": "rooftop",
    f"{L} > Bridge": "bridge",
    f"{L} > Monument": "monument",
    f"{L} > Memorial Site": "monument",
    f"{L} > Historic and Protected Site": "monument",
}

# Kinds a label gives when Foursquare isn't sure ("Restaurant", "Retail"): the name may say more.
SOFT = {"restaurant", "shop", "bar", "venue", "museum", "park", "view", "deli", "grocery", "bodega"}
# Names that can move a place across categories when its label is soft: Foursquare files
# hundreds of NYC meat markets under plain "Restaurant", but "Dave's Meat Market" is a butcher.
STRONG = ["butcher", "fishmarket", "cheese", "liquor", "bodega", "grocery", "market", "books", "records", "flowers"]


def load_kinds() -> dict[str, dict]:
    js = "import('./src/lib/kinds.ts').then(m => process.stdout.write(JSON.stringify(m.kindsJson())))"
    out = subprocess.run(["node", "--no-warnings", "-e", js], cwd=APP, capture_output=True, text=True, encoding="utf-8", check=True)
    kinds = json.loads(out.stdout)
    for k, d in kinds.items():
        d["re"] = re.compile(d["words"]) if d["words"] else None
    missing = {k for k in RULES.values() if k} - kinds.keys()
    if missing:
        sys.exit(f"RULES use kinds that app/src/lib/kinds.ts doesn't define: {sorted(missing)}")
    return kinds


KINDS = load_kinds()


def fold(s: str) -> str:
    s = unicodedata.normalize("NFD", s)
    return "".join(c for c in s if unicodedata.category(c) != "Mn").lower().replace("’", "'").replace("`", "'")


def rule(label: str) -> tuple[str | None, int] | None:
    """Longest RULES prefix for one label: (kind or None, depth), or None if no rule applies."""
    parts = label.split(" > ")
    for n in range(len(parts), 0, -1):
        key = " > ".join(parts[:n])
        if key in RULES:
            return RULES[key], n
    return None


def name_kind(name: str, among: list[str] | None = None, categories: set[str] | None = None) -> str | None:
    n = fold(name)
    for k, d in KINDS.items():
        if among is not None and k not in among:
            continue
        if categories is not None and d["category"] not in categories:
            continue
        if d["re"] and d["re"].search(n):
            return k
    return None


def classify(name: str, labels: list[str] | None) -> tuple[str, str] | None:
    """(category, kind) for a Foursquare place, or None to leave it out of the directory."""
    hits = []
    for label in labels or []:
        r = rule(label)
        if r is None:
            continue
        kind, _ = r
        if kind is None:  # an excluded subtree, e.g. a phone store
            continue
        # Foursquare's most specific label wins ("Italian Restaurant" over "Restaurant");
        # on a tie, its first (primary) label.
        hits.append((label.count(" > "), -len(hits), kind))
    if not hits:
        return None
    best = max(hits)[2]
    categories = {KINDS[h[2]]["category"] for h in hits}
    kind = best
    strong = name_kind(name, among=STRONG)
    if strong and (best in SOFT or KINDS[strong]["category"] in categories):
        kind = strong
    elif best in SOFT:
        kind = name_kind(name, categories=categories) or best
    return KINDS[kind]["category"], kind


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


def download(release: str | None) -> None:
    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs;")
    con.execute(f"CREATE SECRET hf (TYPE huggingface, TOKEN '{token()}')")
    base = "hf://datasets/foursquare/fsq-os-places/release"
    if release is None:
        # Releases are dt=YYYY-MM-DD folders; take the newest.
        rows = con.execute(f"SELECT file FROM glob('{base}/dt=*/places/parquet/*.parquet')").fetchall()
        release = max(r[0].split("dt=")[1].split("/")[0] for r in rows)
    print(f"Release {release}", flush=True)
    RAW.parent.mkdir(parents=True, exist_ok=True)
    con.execute(f"""
      COPY (
        SELECT fsq_place_id AS id, name, latitude AS lat, longitude AS lng, address, fsq_category_labels AS labels
        FROM read_parquet('{base}/dt={release}/places/parquet/*.parquet')
        WHERE latitude BETWEEN {BBOX['min_lat']} AND {BBOX['max_lat']}
          AND longitude BETWEEN {BBOX['min_lng']} AND {BBOX['max_lng']}
          AND date_closed IS NULL
          AND name IS NOT NULL
      ) TO '{RAW.as_posix()}' (FORMAT parquet)
    """)


def main() -> None:
    args = sys.argv[1:]
    release = args[args.index("--release") + 1] if "--release" in args else None
    if "--download" in args or release or not RAW.exists():
        download(release)

    con = duckdb.connect()
    kept = skipped = 0
    by_kind: Counter[str] = Counter()
    with io.open(OUT, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "name", "category", "kind", "lat", "lng", "address"])
        cur = con.execute(f"SELECT id, name, lat, lng, address, labels FROM '{RAW.as_posix()}'")
        while batch := cur.fetchmany(50_000):
            for fsq_id, name, lat, lng, address, labels in batch:
                name = name.strip()
                got = classify(name, labels) if name else None
                if got is None:
                    skipped += 1
                    continue
                category, kind = got
                by_kind[kind] += 1
                w.writerow([fsq_id, name, category, kind, f"{lat:.6f}", f"{lng:.6f}", (address or "").strip()])
                kept += 1
    print(f"Wrote {OUT} ({kept:,} places, {skipped:,} skipped)")
    print("  " + ", ".join(f"{k} {n:,}" for k, n in by_kind.most_common()))


if __name__ == "__main__":
    main()
