"""What each NYC place is, in a word, plus how to reach it: from Foursquare Open Source Places.

The directory load (extract_nyc.py) keeps one of ~30 icon kinds per place and drops the rest.
This keeps what it dropped, for the place card and search (docs/PLACE_DATA.md, 3a):

  detail     the most specific type, cleaned: "Ramen", "Wine bar", "Jazz club", "Art museum"
  website    the place's site
  tel        its phone
  instagram  its Instagram handle
  closed     Foursquare marks it closed (it leaves the directory)

Free (Apache-2.0). Same token as extract_nyc.py (HF_TOKEN, env or scripts/fsq/.env).

    python scripts/fsq/extract_details.py               # download (once) + write out/details_nyc.csv
    python scripts/fsq/extract_details.py --download    # force a fresh download

Output columns: id, detail, website, tel, instagram, closed (1 or empty).
"""

import csv
import io
import os
import re
import sys
from collections import Counter
from pathlib import Path

import duckdb

HERE = Path(__file__).parent
RAW = HERE / "out" / "nyc_details_raw.parquet"
OUT = HERE / "out" / "details_nyc.csv"
BBOX = dict(min_lat=40.477, max_lat=40.918, min_lng=-74.260, max_lng=-73.700)

# Labels too broad to say anything a card doesn't already (the icon covers these).
GENERIC = {
    "Restaurant", "Bar", "Dining and Drinking", "Food and Beverage Retail", "Retail", "Landmarks and Outdoors",
    "Arts and Entertainment", "Nightlife Spot", "Café", "Cafe", "Cafe, Coffee, and Tea House", "Snack Place",
    "Food Court", "Cafeteria", "Community and Government", "Sports and Recreation", "Event",
}

# Leaf label -> what we say. Anything not here is cleaned by the rules in clean().
RENAME = {
    "Pizzeria": "Pizza", "Coffee Shop": "Coffee", "Bagel Shop": "Bagels", "Burger Joint": "Burgers",
    "Fried Chicken Joint": "Fried chicken", "BBQ Joint": "BBQ", "Taco Restaurant": "Tacos", "Donut Shop": "Donuts",
    "Vegan and Vegetarian Restaurant": "Vegetarian", "Ice Cream Parlor": "Ice cream", "Juice Bar": "Juice",
    "Bubble Tea Shop": "Bubble tea", "Sandwich Spot": "Sandwiches", "Breakfast Spot": "Breakfast",
    "Dessert Shop": "Desserts", "Wine Bar": "Wine bar", "Cocktail Bar": "Cocktail bar", "Dive Bar": "Dive bar",
    "Sports Bar": "Sports bar", "Beer Bar": "Beer bar", "Gay Bar": "Gay bar", "Hotel Bar": "Hotel bar",
    "Rooftop Bar": "Rooftop bar", "Karaoke Bar": "Karaoke", "Speakeasy": "Speakeasy", "Pub": "Pub",
    "Lounge": "Lounge", "Steakhouse": "Steakhouse", "Diner": "Diner", "Deli": "Deli", "Bakery": "Bakery",
    "Brewery": "Brewery", "Food Truck": "Food truck", "Fast Food Restaurant": "Fast food", "Tea Room": "Tea",
    "Noodle Restaurant": "Noodles", "Dim Sum Restaurant": "Dim sum", "Hot Pot Restaurant": "Hot pot",
    "Dumpling Restaurant": "Dumplings", "Soup Spot": "Soup", "Salad Restaurant": "Salads",
    "Poke Restaurant": "Poke", "Seafood Restaurant": "Seafood", "Jazz and Blues Venue": "Jazz club",
    "Music Venue": "Live music", "Comedy Club": "Comedy club", "Night Club": "Club",
    "Art Museum": "Art museum", "History Museum": "History museum", "Science Museum": "Science museum",
    "Art Gallery": "Gallery", "Bookstore": "Bookstore", "Record Store": "Records", "Flea Market": "Flea market",
    "Farmers Market": "Farmers market", "Wine Store": "Wine shop", "Cheese Store": "Cheese shop",
    "Butcher": "Butcher", "Gourmet Store": "Specialty food", "Movie Theater": "Movies", "Indie Movie Theater": "Indie movies",
    "Scenic Lookout": "Lookout", "Rock Climbing Spot": "Climbing", "Yoga Studio": "Yoga",
}


def clean(label: str) -> str | None:
    """The most specific part of a Foursquare label, said the way a person would."""
    leaf = label.split(" > ")[-1].strip()
    if leaf in GENERIC:
        return None
    if leaf in RENAME:
        return RENAME[leaf]
    s = re.sub(r"\s+(Restaurant|Joint|Spot|Shop|Store|Place)$", "", leaf)
    if s in GENERIC or not s:
        return None
    # Sentence case after the first word ("Wine Bar" -> "Wine bar"), keeping cuisines' own capitals.
    words = s.split()
    return " ".join([words[0]] + [w if w[:1].isupper() and w.lower() in CAPITALIZED else w.lower() for w in words[1:]])


# Words that stay capitalized mid-phrase (places and peoples).
CAPITALIZED = {w.lower() for w in "American Italian Chinese Japanese Korean Thai Mexican Indian French Spanish Greek Turkish Middle Eastern Caribbean Latin Asian African Ethiopian Vietnamese Peruvian Brazilian Colombian Cuban Dominican Puerto Rican Jamaican Haitian Filipino Malaysian Indonesian Taiwanese Cantonese Szechuan Shanghai Hunan Uyghur Tibetan Nepalese Pakistani Bangladeshi Afghan Persian Lebanese Israeli Moroccan Egyptian Georgian Russian Ukrainian Polish German Austrian Irish British Scandinavian Portuguese Argentinian Venezuelan Salvadoran New York Neapolitan Sicilian Roman Tuscan Southern Cajun Creole Hawaiian".split()}


def detail(labels: list[str] | None) -> str | None:
    """The most specific useful label (the deepest one), cleaned."""
    if not labels:
        return None
    for label in sorted(labels, key=lambda l: -l.count(" > ")):
        d = clean(label)
        if d:
            return d
    return None


def token() -> str:
    t = os.environ.get("HF_TOKEN")
    if not t:
        env = HERE / ".env"
        if env.exists():
            for line in io.open(env, encoding="utf-8"):
                if line.startswith("HF_TOKEN="):
                    t = line.split("=", 1)[1].strip()
    if not t:
        sys.exit("Set HF_TOKEN (see extract_nyc.py)")
    return t


def download() -> None:
    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs;")
    con.execute(f"CREATE SECRET hf (TYPE huggingface, TOKEN '{token()}')")
    base = "hf://datasets/foursquare/fsq-os-places/release"
    rows = con.execute(f"SELECT file FROM glob('{base}/dt=*/places/parquet/*.parquet')").fetchall()
    release = max(r[0].split("dt=")[1].split("/")[0] for r in rows)
    print(f"Release {release}", flush=True)
    RAW.parent.mkdir(parents=True, exist_ok=True)
    con.execute(f"""
      COPY (
        SELECT fsq_place_id AS id, fsq_category_labels AS labels, tel, website, instagram, date_closed
        FROM read_parquet('{base}/dt={release}/places/parquet/*.parquet')
        WHERE latitude BETWEEN {BBOX['min_lat']} AND {BBOX['max_lat']}
          AND longitude BETWEEN {BBOX['min_lng']} AND {BBOX['max_lng']}
      ) TO '{RAW.as_posix()}' (FORMAT parquet)
    """)


def main() -> None:
    if "--download" in sys.argv or not RAW.exists():
        download()
    con = duckdb.connect()
    cur = con.execute(f"SELECT id, labels, tel, website, instagram, date_closed FROM '{RAW.as_posix()}'")
    counts: Counter[str] = Counter()
    n = 0
    with io.open(OUT, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "detail", "website", "tel", "instagram", "closed"])
        while batch := cur.fetchmany(20000):
            for id_, labels, tel, website, instagram, closed in batch:
                d = detail(labels)
                ig = (instagram or "").strip().lstrip("@").lower() or None
                if not (d or website or tel or ig or closed):
                    continue
                if d:
                    counts[d] += 1
                w.writerow([id_, d or "", (website or "").strip()[:300], (tel or "").strip()[:40], ig or "", "1" if closed else ""])
                n += 1
    print(f"{n} rows -> {OUT}")
    print("Most common details:", ", ".join(f"{d} {c}" for d, c in counts.most_common(40)))


if __name__ == "__main__":
    main()
