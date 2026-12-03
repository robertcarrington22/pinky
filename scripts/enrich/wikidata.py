"""Stage `wikidata`: Wikidata items in the five boroughs, matched to places, then Wikipedia.

1. Tiles: every item with coordinates (P625) in NYC, via SPARQL on query.wikidata.org, one bbox
   tile at a time (a tile that times out is split in four), 1 s apart, one request at a time.
   Pulls label, description, P31 and the Foursquare venue ID (P1968, an exact match to our ids).
2. Match: P1968 equal to a place id, else name similarity + distance (< 150 m; parks, views and
   museums up to 400 m), never to stations, streets, neighborhoods, schools and lists.
3. Entities: full claims for matched items (wbgetentities, 50 at a time): inception / opening
   date, image (P18), official website, Instagram, heritage designation, architect, awards,
   enwiki sitelink, and identifiers only (Yelp, TripAdvisor, OpenTable, Resy, Michelin...).
4. Wikipedia: REST summary (extract + thumbnail) for each enwiki title. CC BY-SA 4.0: the license
   and page URL are stored for attribution; the text is a source to rewrite, never shown as ours.

Wikidata is CC0.
"""

from __future__ import annotations

import json
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

from core import (NYC_BBOX, STOP, HttpError, PlaceIndex, Progress, Run, connect, done_keys, get_json, jdump,
                  log, mark, match_records, now_iso)

SPARQL = "https://query.wikidata.org/sparql"
WD_API = "https://www.wikidata.org/w/api.php"
TILE = 0.04

QUERY = """SELECT ?item ?label ?desc ?coord ?p31 ?fsq WHERE {
  SERVICE wikibase:box {
    ?item wdt:P625 ?coord .
    bd:serviceParam wikibase:cornerSouthWest "Point(%f %f)"^^geo:wktLiteral .
    bd:serviceParam wikibase:cornerNorthEast "Point(%f %f)"^^geo:wktLiteral .
  }
  ?item rdfs:label ?label FILTER(LANG(?label) = "en")
  OPTIONAL { ?item schema:description ?desc FILTER(LANG(?desc) = "en") }
  OPTIONAL { ?item wdt:P31 ?p31 }
  OPTIONAL { ?item wdt:P1968 ?fsq }
}"""

# Not places people go: transit, streets, areas, schools, lists, people, vessels.
BLOCK_P31 = {
    "Q55488", "Q928830", "Q1793804", "Q12819564", "Q2175765", "Q953806", "Q4663385", "Q55485", "Q18543139",
    "Q79007", "Q34442", "Q1251403", "Q2143825", "Q174782", "Q3343298", "Q1311958",
    "Q123705", "Q2983893", "Q3957", "Q515", "Q1093829", "Q486972", "Q17343829", "Q1549591", "Q62049",
    "Q3914", "Q9842", "Q159334", "Q149566", "Q1244442", "Q2385804", "Q13406463", "Q4167836", "Q5", "Q11446",
    "Q1248784", "Q1802963", "Q83620", "Q15243209", "Q2065736", "Q7075", "Q3918", "Q189004", "Q875538",
}

# Identifier properties worth keeping (IDs only; we never fetch those sites).
ID_PROPS = {
    "P1968": "foursquare", "P3108": "yelp", "P3134": "tripadvisor", "P2003": "instagram", "P2002": "twitter",
    "P2013": "facebook", "P7085": "tiktok", "P3984": "subreddit", "P8253": "osm_object", "P402": "osm_relation",
    "P646": "freebase", "P2671": "google_kg", "P6375": "address", "P1329": "phone", "P968": "email",
    "P8814": "michelin_guide", "P10391": "michelin_restaurant", "P7959": "opentable", "P9025": "resy",
    "P3417": "quora", "P1997": "facebook_places", "P4552": "mountain_range", "P2044": "elevation",
    "P1435": "heritage", "P649": "nrhp", "P2124": "member_count",
}


def tiles():
    s, w, n, e = NYC_BBOX
    lat = s
    while lat < n:
        lng = w
        while lng < e:
            yield (round(lat, 4), round(lng, 4), round(min(lat + TILE, n), 4), round(min(lng + TILE, e), 4))
            lng += TILE
        lat += TILE


def sparql(q: str) -> list[dict]:
    body = urllib.parse.urlencode({"query": q, "format": "json"}).encode()
    d = get_json(SPARQL, data=body, timeout=90, retries=2, backoff=20,
                 headers={"Accept": "application/sparql-results+json", "Content-Type": "application/x-www-form-urlencoded"})
    return d["results"]["bindings"]


def fetch_tile(db, t: tuple, depth: int = 0) -> int:
    s, w, n, e = t
    try:
        rows = sparql(QUERY % (w, s, e, n))
    except (HttpError, TimeoutError, OSError) as ex:
        if depth < 3:
            log(f"[wikidata] tile {t} failed ({ex}); splitting")
            ms, mw = (s + n) / 2, (w + e) / 2
            return sum(fetch_tile(db, q, depth + 1) for q in
                       [(s, w, ms, mw), (s, mw, ms, e), (ms, w, n, mw), (ms, mw, n, e)])
        raise
    finally:
        time.sleep(1.0)
    items: dict[str, dict] = {}
    for r in rows:
        qid = r["item"]["value"].rsplit("/", 1)[-1]
        it = items.setdefault(qid, {"label": r["label"]["value"], "desc": r.get("desc", {}).get("value"),
                                    "coord": r["coord"]["value"], "p31": set(), "fsq": set()})
        if "p31" in r:
            it["p31"].add(r["p31"]["value"].rsplit("/", 1)[-1])
        if "fsq" in r:
            it["fsq"].add(r["fsq"]["value"])
    key = ",".join(map(str, t))
    db.execute("begin immediate")
    for qid, it in items.items():
        try:
            lng, lat = (float(x) for x in it["coord"].replace("Point(", "").rstrip(")").split())
        except ValueError:
            continue
        db.execute("insert or replace into wd_items values (?,?,?,?,?,?,?)",
                   (qid, it["label"], it["desc"], lat, lng, jdump({"p31": sorted(it["p31"]), "fsq": sorted(it["fsq"])}), key))
    db.execute("commit")
    return len(items)


def match(db) -> int:
    idx = PlaceIndex(db)
    big = {"park", "view", "museum"}
    recs, exact = [], []
    for qid, label, lat, lng, meta in db.execute("select qid, label, lat, lng, p31 from wd_items"):
        m = json.loads(meta)
        for f in m["fsq"]:
            if f in idx.by_id:
                exact.append((f, qid))
        if BLOCK_P31 & set(m["p31"]):
            continue
        recs.append({"id": qid, "names": [label], "lat": lat, "lng": lng})

    def accept(sim, d, hn, p):
        if p[2] in big:
            return (sim >= 0.9 and d <= 400) or (sim >= 0.8 and d <= 150)
        return (sim >= 0.9 and d <= 150) or (sim >= 0.8 and d <= 60)
    match_records(db, idx, "wikidata", recs, radius=400, accept=accept)
    # One item, one place: "Rockefeller Center" is the plaza, not the 10 shops and rooftops named
    # "... at Rockefeller Center", and "Zabar's" is not "Zabar's Al Fresco". Keep each item's best
    # place (score, then the closest name, then distance).
    db.execute("begin immediate")
    db.execute("""delete from matches where source='wikidata' and rowid not in (
                    select rowid from (select rowid, row_number() over (partition by source_id
                                       order by score desc, name_sim desc, distance_m) rn
                                       from matches where source='wikidata') where rn = 1)""")
    # A bar or gym named after its building ("Terrazzo Bryant Park" / The Bryant, "EOS Fit Club" /
    # the EŌS skyscraper) is not the building: needs a near-exact name.
    db.execute("""delete from matches where source='wikidata' and name_sim < 0.97 and rowid in (
                    select m.rowid from matches m join places p on p.id = m.place_id join wd_items w on w.qid = m.source_id
                    where m.source='wikidata' and p.category in ('food','bar','coffee','shop','music')
                      and (lower(w.description) like '%building%' or lower(w.description) like '%skyscraper%'
                           or lower(w.description) like '%hostel%' or lower(w.description) like '%hotel%'
                           or lower(w.description) like '%tower%' or lower(w.description) like '%residential%'
                           or lower(w.description) like '%apartment%' or lower(w.description) like '%office%'))""")
    n = db.execute("select count(*) from matches where source='wikidata'").fetchone()[0]
    db.execute("commit")
    # Exact Foursquare-ID links win over name matches.
    db.execute("begin immediate")
    for pid, qid in exact:
        db.execute("delete from matches where source='wikidata' and place_id=?", (pid,))
        db.execute("insert into matches values (?,?,?,?,?,?,datetime('now'))", (pid, "wikidata", qid, 1.5, 0, 1.0))
    db.execute("commit")
    log(f"[wikidata] {len(exact)} exact Foursquare-ID links")
    return n + len(exact)


def claim_values(claims: dict, prop: str) -> list:
    out = []
    for c in claims.get(prop, []):
        dv = c.get("mainsnak", {}).get("datavalue", {})
        v = dv.get("value")
        if v is None:
            continue
        if isinstance(v, dict):
            if "id" in v:
                v = v["id"]
            elif "time" in v:
                v = v["time"].lstrip("+")[:10]
            elif "amount" in v:
                v = v["amount"].lstrip("+")
            elif "text" in v:
                v = v["text"]
        out.append(v)
    return out


def wbget(ids: list[str], props: str) -> dict:
    q = urllib.parse.urlencode({"action": "wbgetentities", "ids": "|".join(ids), "props": props,
                                "languages": "en", "format": "json", "maxlag": 5})
    return get_json(f"{WD_API}?{q}", timeout=60).get("entities", {})


def fetch_entities(db, refresh_days, limit) -> int:
    want = [q for (q,) in db.execute("select distinct source_id from matches where source='wikidata'")]
    done = done_keys(db, "wd_entity", refresh_days)
    todo = [q for q in want if q not in done][: limit or None]
    prog = Progress("wikidata entities", len(todo))
    for i in range(0, len(todo), 50):
        if STOP.is_set():
            break
        batch = todo[i:i + 50]
        ents = wbget(batch, "labels|descriptions|claims|sitelinks")
        time.sleep(0.5)
        # Labels for referenced items (types, designations, architects, awards).
        refs = set()
        for e in ents.values():
            cl = e.get("claims", {})
            for p in ("P31", "P1435", "P84", "P166"):
                refs.update(v for v in claim_values(cl, p) if isinstance(v, str) and v.startswith("Q"))
        labels = {}
        refs = sorted(refs)
        for j in range(0, len(refs), 50):
            for q, e in wbget(refs[j:j + 50], "labels").items():
                labels[q] = e.get("labels", {}).get("en", {}).get("value", q)
            time.sleep(0.5)
        db.execute("begin immediate")
        for qid in batch:
            e = ents.get(qid)
            if not e or "missing" in e:
                mark(db, "wd_entity", qid, "missing")
                continue
            cl = e.get("claims", {})
            lab = lambda p: [labels.get(v, v) for v in claim_values(cl, p)]  # noqa: E731
            ids = {name: claim_values(cl, p) for p, name in ID_PROPS.items() if p in cl}
            inception = (claim_values(cl, "P571") + claim_values(cl, "P1619") + claim_values(cl, "P580"))
            enwiki = e.get("sitelinks", {}).get("enwiki", {}).get("title")
            db.execute("insert or replace into wd_entities values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (
                qid, e.get("labels", {}).get("en", {}).get("value"), e.get("descriptions", {}).get("en", {}).get("value"),
                jdump(lab("P31")), inception[0] if inception else None, (claim_values(cl, "P18") or [None])[0],
                (claim_values(cl, "P856") or [None])[0], (claim_values(cl, "P2003") or [None])[0],
                jdump(lab("P1435")), jdump(lab("P84")), jdump(lab("P166")), enwiki, jdump(ids),
                jdump({"claims": {p: claim_values(cl, p) for p in cl}, "sitelinks": sorted(e.get("sitelinks", {}))}),
                now_iso()))
            mark(db, "wd_entity", qid, "ok")
        db.execute("commit")
        prog.tick(len(batch))
    prog.report(final=True)
    return len(todo)


def fetch_wikipedia(db, refresh_days, limit) -> int:
    titles = [t for (t,) in db.execute("select distinct enwiki from wd_entities where enwiki is not null")]
    done = done_keys(db, "wikipedia", refresh_days)
    todo = [t for t in titles if t not in done][: limit or None]
    prog = Progress("wikipedia", len(todo))

    def one(title: str):
        if STOP.is_set():
            return title, None, "stopped"
        url = "https://en.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(title.replace(" ", "_"), safe="")
        try:
            return title, get_json(url, timeout=30, retries=2), None
        except HttpError as e:
            return title, None, f"http {e.status}"
        except Exception as e:  # noqa: BLE001
            return title, None, repr(e)

    with ThreadPoolExecutor(4) as ex:
        for title, d, err in ex.map(one, todo):
            if err == "stopped":
                continue
            if d is None:
                mark(db, "wikipedia", title, "missing" if err and err.startswith("http 404") else "error", err)
            else:
                db.execute("insert or replace into wp_summary values (?,?,?,?,?,?,?,?)", (
                    title, d.get("extract"), d.get("description"), (d.get("thumbnail") or {}).get("source"),
                    d.get("content_urls", {}).get("desktop", {}).get("page"), "CC BY-SA 4.0",
                    jdump({k: d.get(k) for k in ("type", "title", "displaytitle", "originalimage", "coordinates", "timestamp", "wikibase_item")}),
                    now_iso()))
                mark(db, "wikipedia", title, "ok")
            prog.tick()
    prog.report(final=True)
    return len(todo)


def run(args) -> None:
    db = connect()
    with Run(db, "wikidata", {"refresh_days": args.refresh_days, "limit": args.limit}) as run_:
        done = done_keys(db, "wd_tile", args.refresh_days)
        todo = [t for t in tiles() if ",".join(map(str, t)) not in done]
        prog = Progress("wikidata tiles", len(todo), every=30)
        for t in todo:
            if STOP.is_set():
                break
            key = ",".join(map(str, t))
            try:
                n = fetch_tile(db, t)
                mark(db, "wd_tile", key, "ok")
                prog.tick(items=n)
            except Exception as e:  # noqa: BLE001
                mark(db, "wd_tile", key, "error", repr(e))
                log(f"[wikidata] tile {key}: ERROR {e!r}")
                prog.tick(errors=1)
        prog.report(final=True)
        if STOP.is_set():
            return
        n = match(db)
        log(f"[wikidata] {db.execute('select count(*) from wd_items').fetchone()[0]} items, {n} place matches")
        fetch_entities(db, args.refresh_days, None)
        if not STOP.is_set():
            fetch_wikipedia(db, args.refresh_days, None)
        run_.note = f"{n} matches"
