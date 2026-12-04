"""Stage `osm`: OpenStreetMap places in NYC via Overpass, by tiles, matched by name + distance.

Broader than scripts/osm/extract_osm.py (food and drink only): every named amenity people go out
for, shops, parks and gardens, museums, galleries, viewpoints, attractions, historic sites and
breweries. All tags are kept (opening_hours, cuisine, diet:*, outdoor_seating, wheelchair,
reservation, takeaway, delivery, website, phone, wikidata, brand, start_date...).

Polite: one request at a time, 2 s between tiles, falling back across public mirrors.
Data © OpenStreetMap contributors, ODbL 1.0: keep it attributed and in its own table.
"""

from __future__ import annotations

import time
import urllib.parse

from core import (NYC_BBOX, STOP, PlaceIndex, Progress, Run, connect, done_keys, get_json, house_number, jdump,
                  log, mark, match_records)

MIRRORS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter",
           "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
TILE = 0.05
AMENITY = ("restaurant|cafe|bar|pub|fast_food|ice_cream|biergarten|food_court|nightclub|theatre|cinema|arts_centre|"
           "music_venue|marketplace|library|events_venue|community_centre|planetarium")
LEISURE = "park|garden|nature_reserve|dog_park|beach_resort|marina|sports_centre|stadium|bowling_alley|amusement_arcade|escape_game|water_park|ice_rink"
TOURISM = "museum|gallery|attraction|viewpoint|zoo|aquarium|theme_park"

QUERY = """[out:json][timeout:180];
(
  nwr["name"]["amenity"~"^({a})$"]({b});
  nwr["name"]["shop"]({b});
  nwr["name"]["leisure"~"^({l})$"]({b});
  nwr["name"]["tourism"~"^({t})$"]({b});
  nwr["name"]["historic"]({b});
  nwr["name"]["craft"~"^(brewery|winery|distillery)$"]({b});
);
out center tags;"""


def tiles():
    s, w, n, e = NYC_BBOX
    lat = s
    while lat < n:
        lng = w
        while lng < e:
            yield (round(lat, 4), round(lng, 4), round(min(lat + TILE, n), 4), round(min(lng + TILE, e), 4))
            lng += TILE
        lat += TILE


def fetch(t: tuple) -> dict:
    q = QUERY.format(a=AMENITY, l=LEISURE, t=TOURISM, b=",".join(map(str, t)))
    body = urllib.parse.urlencode({"data": q}).encode()
    last = None
    for url in MIRRORS:
        try:
            return get_json(url, data=body, timeout=200, retries=2, backoff=15)
        except Exception as e:  # busy mirror: the next one
            last = e
            log(f"[osm] {url}: {e!r}")
            time.sleep(5)
    raise last  # type: ignore[misc]


def save(db, t: tuple, data: dict) -> int:
    key = ",".join(map(str, t))
    n = 0
    db.execute("begin immediate")
    for e in data.get("elements", []):
        tags = e.get("tags", {})
        lat = e.get("lat") or e.get("center", {}).get("lat")
        lng = e.get("lon") or e.get("center", {}).get("lon")
        if lat is None or not tags.get("name"):
            continue
        db.execute("insert or replace into osm_elements values (?,?,?,?,?,?)",
                   (f"{e['type'][0]}{e['id']}", tags["name"], lat, lng, jdump(tags), key))
        n += 1
    db.execute("commit")
    return n


def match(db) -> int:
    import json
    idx = PlaceIndex(db)
    big = {"park", "view", "museum"}
    recs = []
    for oid, name, lat, lng, tags in db.execute("select osm_id, name, lat, lng, tags from osm_elements"):
        t = json.loads(tags)
        names = [name] + [t[k] for k in ("alt_name", "official_name", "brand", "name:en", "old_name") if t.get(k)]
        hn = t.get("addr:housenumber")
        recs.append({"id": oid, "names": names, "lat": lat, "lng": lng, "hn": house_number(hn) if hn else ""})

    def accept(sim, d, hn, p):
        if p[2] in big:
            return (sim >= 0.9 and d <= 400) or (sim >= 0.8 and d <= 100)
        if sim >= 0.9:
            return d <= 80
        if sim >= 0.85:  # below this, mostly a neighbor in the same building (see opendata)
            return d <= 50 or (hn and d <= 80)
        return False
    return match_records(db, idx, "osm", recs, radius=400, accept=accept)


def run(args) -> None:
    db = connect()
    with Run(db, "osm", {"refresh_days": args.refresh_days}) as run_:
        done = done_keys(db, "osm_tile", args.refresh_days)
        todo = [t for t in tiles() if ",".join(map(str, t)) not in done]
        if args.limit:
            todo = todo[: args.limit]
        prog = Progress("osm tiles", len(todo), every=30)
        for t in todo:
            if STOP.is_set():
                break
            key = ",".join(map(str, t))
            try:
                n = save(db, t, fetch(t))
                mark(db, "osm_tile", key, "ok")
                prog.tick(elements=n)
            except Exception as e:  # noqa: BLE001
                mark(db, "osm_tile", key, "error", repr(e))
                log(f"[osm] tile {key}: ERROR {e!r}")
                prog.tick(errors=1)
            time.sleep(2)
        prog.report(final=True)
        if not STOP.is_set():
            n = match(db)
            total = db.execute("select count(*) from osm_elements").fetchone()[0]
            run_.note = f"{total} elements, {n} place matches"
            log(f"[osm] {run_.note}")
