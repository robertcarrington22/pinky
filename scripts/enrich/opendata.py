"""Stage `opendata`: bulk pulls from NYC Open Data and data.ny.gov (Socrata), matched locally.

  dohmh   DOHMH Restaurant Inspection Results (43nn-pn8j): latest grade + date, cuisine, phone,
          CAMIS, BBL/BIN. One row per CAMIS (the dataset has one row per violation).
  sla     NY State Liquor Authority, Current Active Licenses (data.ny.gov 9s3h-dpkz), NYC counties:
          class 03xx/04xx = on-premises liquor (full bar), 02xx = wine and beer, 01xx = beer.
          The "original issue date" resets on renewal in the new SLA system, so it is kept but not
          used as an opening year.
  dining  Dining Out NYC Locations (fpeh-f7ci): issued sidewalk/roadway café licenses = outdoor seating.
  lpc     LPC Individual Landmark Sites (buis-pvji, matched by name), Individual Landmark and Historic
          District Building Database (gpmc-yuvp: polygons with year built, architect, style, district;
          a place inside one, or with a DOHMH/Dining Out BIN that has one), Scenic Landmarks (qexa-qpj6).
  parks   NYC Parks Properties (enfh-gkve): acres, type, acquisition date, waterfront.

Each dataset is one unit in fetch_log ('opendata', name); --refresh-days re-downloads. Matching
is always redone (cheap). Public domain / NYC Open Data terms of use.
"""

from __future__ import annotations

import json
import urllib.parse

from core import (STOP, PlaceIndex, Progress, Run, connect, done_keys, fold, geom_bbox, geom_contains,
                  geom_dist_m, get_json, house_number, jdump, log, mark, match_records, name_sim)

NYC = "https://data.cityofnewyork.us/resource/"
NYS = "https://data.ny.gov/resource/"
COUNTIES = "('New York','Kings','Queens','Bronx','Richmond')"


def socrata(base: str, ds: str, params: dict, page: int = 50_000):
    off = 0
    while not STOP.is_set():
        q = dict(params, **{"$limit": page, "$offset": off})
        q.setdefault("$order", ":id")
        rows = get_json(base + ds + ".json?" + urllib.parse.urlencode(q), timeout=300, retries=4)
        yield from rows
        if len(rows) < page:
            return
        off += page
        log(f"[opendata] {ds}: {off} rows")


def fnum(v) -> float | None:
    try:
        f = float(v)
        return f if f != 0 else None
    except (TypeError, ValueError):
        return None


def day(v) -> str | None:
    return v[:10] if v and not v.startswith("1900") else None


# ---------------------------------------------------------------------------------------------- pulls

def pull_dohmh(db) -> int:
    cols = "camis,dba,boro,building,street,zipcode,phone,cuisine_description,inspection_date,grade,grade_date,latitude,longitude,bbl,bin"
    agg: dict[str, dict] = {}
    for r in socrata(NYC, "43nn-pn8j", {"$select": cols, "$order": "camis"}):
        c = r.get("camis")
        if not c:
            continue
        a = agg.setdefault(c, {"camis": c, "name": r.get("dba"), "boro": r.get("boro"), "building": r.get("building"),
                               "street": r.get("street"), "zipcode": r.get("zipcode"), "phone": r.get("phone"),
                               "cuisine": r.get("cuisine_description"), "bbl": r.get("bbl"), "bin": r.get("bin"),
                               "lat": fnum(r.get("latitude")), "lng": fnum(r.get("longitude")),
                               "grade": None, "grade_date": None, "last_inspection": None})
        insp = day(r.get("inspection_date"))
        if insp and (a["last_inspection"] or "") < insp:
            a["last_inspection"] = insp
        gd = day(r.get("grade_date"))
        if r.get("grade") and gd and (a["grade_date"] or "") < gd:
            a["grade"], a["grade_date"] = r["grade"], gd
    if STOP.is_set():
        return 0
    db.execute("begin immediate")
    db.execute("delete from od_dohmh")
    db.executemany("insert into od_dohmh values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", [
        (a["camis"], a["name"], a["boro"], a["building"], a["street"], a["zipcode"], a["phone"], a["cuisine"],
         a["grade"], a["grade_date"], a["last_inspection"], a["bbl"], a["bin"], a["lat"], a["lng"], None)
        for a in agg.values()])
    db.execute("commit")
    return len(agg)


def liquor_class(cls: str | None) -> str | None:
    c = (cls or "").lstrip("0")
    if not c.isdigit():
        return None
    n = int(c)
    if n in (81, 71, 100, 91, 82, 72, 524, 593, 512) or n < 60:   # groceries, stores, wholesale, makers
        return "off_premises"
    if 300 <= n < 500:
        return "full_bar"
    if 200 <= n < 300 or n in (111, 138):
        return "beer_wine"
    return None


def pull_sla(db) -> int:
    rows = list(socrata(NYS, "9s3h-dpkz", {"$where": f"premisescounty in {COUNTIES}"}))
    if STOP.is_set():
        return 0
    db.execute("begin immediate")
    db.execute("delete from od_sla")
    for r in rows:
        g = r.get("georeference") or {}
        lng, lat = (g.get("coordinates") or [None, None])[:2]
        db.execute("insert or replace into od_sla values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (
            r["licensepermitid"], r.get("dba"), r.get("legalname"), r.get("class"), r.get("description"),
            liquor_class(r.get("class")), r.get("actualaddressofpremises"), r.get("zipcode"), r.get("premisescounty"),
            day(r.get("originalissuedate")), day(r.get("lastissuedate")), day(r.get("expirationdate")), lat, lng,
            jdump({k: v for k, v in r.items() if not k.startswith(":@")})))
    db.execute("commit")
    return len(rows)


def pull_dining(db) -> int:
    rows = list(socrata(NYC, "fpeh-f7ci", {}))
    db.execute("begin immediate")
    db.execute("delete from od_dining_out")
    for i, r in enumerate(rows):
        key = f"{r.get('bbl') or ''}:{fold(r.get('assumed_name_s') or r.get('business_legal_name'))}:{r.get('license_type')}:{i}"
        db.execute("insert or replace into od_dining_out values (?,?,?,?,?,?,?,?,?,?,?,?,?)", (
            key, r.get("assumed_name_s"), r.get("business_legal_name"), r.get("street"), r.get("borough"),
            r.get("license_type"), r.get("license_status"), day(r.get("license_issue_date")), r.get("bin"), r.get("bbl"),
            fnum(r.get("latitude")), fnum(r.get("longitude")),
            jdump({k: v for k, v in r.items() if not k.startswith(":@") and k != "location"})))
    db.execute("commit")
    return len(rows)


def pull_lpc(db) -> int:
    sites = list(socrata(NYC, "buis-pvji", {"$select": "lpc_lpnumb,lpc_name,address,bbl,desdate,landmarkty,lpc_sitest,latitude,longitude"}))
    db.execute("begin immediate")
    db.execute("delete from od_landmarks")
    for r in sites:
        db.execute("insert or replace into od_landmarks values (?,?,?,?,?,?,?,?,?,?)", (
            r.get("lpc_lpnumb"), r.get("lpc_name"), r.get("address"), r.get("bbl"), r.get("desdate"), r.get("landmarkty"),
            r.get("lpc_sitest"), fnum(r.get("latitude")), fnum(r.get("longitude")), jdump(r)))
    db.execute("commit")
    scenic = list(socrata(NYC, "qexa-qpj6", {"$select": "lp_number,scen_lm_na,desdate,status"}))
    db.execute("begin immediate")
    db.execute("delete from od_scenic")
    for r in scenic:
        db.execute("insert or replace into od_scenic values (?,?,?,?)", (r.get("lp_number"), r.get("scen_lm_na"), day(r.get("desdate")), jdump(r)))
    db.execute("commit")
    n = 0
    db.execute("begin immediate")
    db.execute("delete from od_lpc_buildings")
    cols = "the_geom,bin,bbl,des_addres,date_combo,date_low,arch_build,style_prim,use_orig,build_nme,hist_dist,lm_orig,lm_new"
    for i, r in enumerate(socrata(NYC, "gpmc-yuvp", {"$select": cols}, page=20_000)):
        g = r.get("the_geom")
        bb = geom_bbox(g) if g else None
        clean = lambda v: None if v in (None, "0", "") else v  # noqa: E731
        lm = clean(r.get("lm_new")) or clean(r.get("lm_orig"))
        db.execute("insert or replace into od_lpc_buildings values (?,?,?,?,?,?,?,?,?,?,?,?,?)", (
            f"{r.get('bin') or ''}:{i}", clean(r.get("bin")), clean(r.get("bbl")), r.get("des_addres"),
            clean(r.get("date_combo")) or clean(r.get("date_low")), clean(r.get("arch_build")), clean(r.get("style_prim")),
            clean(r.get("use_orig")), clean(r.get("build_nme")), clean(r.get("hist_dist")), lm,
            jdump(bb) if bb else None, jdump(g) if g else None))
        n += 1
    db.execute("commit")
    return len(sites) + len(scenic) + n


def pull_parks(db) -> int:
    rows = list(socrata(NYC, "enfh-gkve", {"$select": "gispropnum,name311,signname,typecategory,subcategory,acres,acquisitiondate,waterfront,address,multipolygon,retired",
                                           "$where": "retired = false"}))
    db.execute("begin immediate")
    db.execute("delete from od_parks")
    for r in rows:
        g = r.get("multipolygon")
        bb = geom_bbox(g) if g else None
        lat = (bb[1] + bb[3]) / 2 if bb else None
        lng = (bb[0] + bb[2]) / 2 if bb else None
        db.execute("insert or replace into od_parks values (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (
            r.get("gispropnum"), r.get("name311"), r.get("signname"), r.get("typecategory"), r.get("subcategory"),
            fnum(r.get("acres")), day(r.get("acquisitiondate")), 1 if r.get("waterfront") in (True, "true") else 0,
            r.get("address"), jdump(bb) if bb else None, jdump(g) if g else None, lat, lng, None))
    db.execute("commit")
    return len(rows)


PULLS = {"dohmh": pull_dohmh, "sla": pull_sla, "dining": pull_dining, "lpc": pull_lpc, "parks": pull_parks}


# ---------------------------------------------------------------------------------------------- matching

def accept_business(sim: float, d: float, hn: bool, p) -> bool:
    """Name + distance (+ house number). Tuned on spot checks: Foursquare pins sit up to ~70 m off.
    Below 0.85 about half the matches were a different business in the same building (Emilios /
    Elio's, Masala Dosa / Madras Dosa, Gramercy Eatery / Gramercy Theatre), so they are dropped:
    a health grade on the wrong place is worse than none."""
    if sim >= 0.9:
        return d <= 80
    if sim >= 0.85:
        return d <= 50 or (hn and d <= 80)
    return False


def match_all(db) -> dict[str, int]:
    idx = PlaceIndex(db)
    out = {}
    recs = ({"id": c, "names": [n], "lat": la, "lng": lo, "hn": house_number(b)}
            for c, n, la, lo, b in db.execute("select camis, name, lat, lng, building from od_dohmh"))
    out["dohmh"] = match_records(db, idx, "dohmh", list(recs), radius=80, accept=accept_business,
                                 categories={"food", "bar", "coffee", "music", "shop", "museum", "view", "park"})
    recs = [{"id": i, "names": [n, ln], "lat": la, "lng": lo, "hn": house_number(a)}
            for i, n, ln, la, lo, a, lq in db.execute("select license_id, name, legal_name, lat, lng, address, liquor from od_sla")
            if lq in ("full_bar", "beer_wine")]
    out["sla"] = match_records(db, idx, "sla", recs, radius=80, accept=accept_business, per_place=3,
                               categories={"food", "bar", "coffee", "music", "museum", "view", "shop", "park"})
    recs = [{"id": i, "names": [n, ln], "lat": la, "lng": lo, "hn": house_number(s)}
            for i, n, ln, la, lo, s, st in db.execute("select id, name, legal_name, lat, lng, street, status from od_dining_out")
            if (st or "").lower() in ("issued", "active", "approved")]
    out["dining_out"] = match_records(db, idx, "dining_out", recs, radius=80, accept=accept_business,
                                      categories={"food", "bar", "coffee", "music"})  # not shops: a store's LLC name hit a cafe
    # Individual landmarks by name: museums, parks, views, music halls and old bars/restaurants.
    recs = [{"id": i, "names": [n], "lat": la, "lng": lo} for i, n, la, lo in
            db.execute("select lp_number, name, lat, lng from od_landmarks where lp_number is not null")]
    # A landmark's point is its lot's centroid, so big sites (the Met) sit a few hundred meters
    # from the pin: allow that only for a near-exact name.
    out["lpc_landmark"] = match_records(db, idx, "lpc_landmark", recs, radius=400,
                                        accept=lambda s, d, hn, p: (s >= 0.97 and d <= 400) or (s >= 0.88 and d <= 150))
    out["lpc_building"] = match_buildings(db, idx)
    out["scenic"] = match_scenic(db, idx)
    out["parks"] = match_parks(db, idx)
    return out


def match_buildings(db, idx: PlaceIndex) -> int:
    """A place inside an LPC building polygon, or whose DOHMH/Dining Out BIN has one."""
    CELL = 0.002
    grid: dict[tuple[int, int], list] = {}
    by_bin: dict[str, str] = {}
    for bid, b, bb in db.execute("select id, bin, bbox from od_lpc_buildings where bbox is not null"):
        x0, y0, x1, y1 = json.loads(bb)
        for i in range(int(y0 / CELL), int(y1 / CELL) + 1):
            for j in range(int(x0 / CELL) - 1, int(x1 / CELL) + 1):
                grid.setdefault((i, j), []).append((bid, x0, y0, x1, y1))
        if b:
            by_bin.setdefault(b, bid)
    geoms: dict[str, dict] = {}
    found: dict[str, tuple[str, str]] = {}
    for pid, p in idx.by_id.items():
        lat, lng = p[3], p[4]
        for bid, x0, y0, x1, y1 in grid.get((int(lat / CELL), int(lng / CELL)), ()):
            if x0 <= lng <= x1 and y0 <= lat <= y1:
                if bid not in geoms:
                    geoms[bid] = json.loads(db.execute("select geom from od_lpc_buildings where id=?", (bid,)).fetchone()[0])
                if geom_contains(geoms[bid], lng, lat):
                    found[pid] = (bid, "inside")
                    break
    for pid, b in db.execute("""select m.place_id, d.bin from matches m join od_dohmh d on d.camis = m.source_id
                                where m.source='dohmh' and d.bin is not null
                                union select m.place_id, o.bin from matches m join od_dining_out o on o.id = m.source_id
                                where m.source='dining_out' and o.bin is not null"""):
        if pid not in found and b in by_bin:
            found[pid] = (by_bin[b], "bin")
    db.execute("begin immediate")
    db.execute("delete from matches where source='lpc_building'")
    db.executemany("insert into matches values (?,?,?,?,?,?,datetime('now'))",
                   [(pid, "lpc_building", bid, 1.0 if how == "inside" else 0.9, 0, None) for pid, (bid, how) in found.items()])
    db.execute("commit")
    return len(found)


def match_scenic(db, idx: PlaceIndex) -> int:
    parks = [p for p in idx.by_id.values() if p[2] in ("park", "view")]
    rows = []
    for lp, name in db.execute("select lp_number, name from od_scenic"):
        best = max(parks, key=lambda p: (name_sim(p[1], name), p[6]), default=None)
        if best and name_sim(best[1], name) >= 0.95:
            for p in parks:  # every place of the same name (duplicates), keep all
                if p[1] == best[1]:
                    rows.append((p[0], "scenic", lp, 1.0, 0, 1.0))
    db.execute("begin immediate")
    db.execute("delete from matches where source='scenic'")
    db.executemany("insert or replace into matches values (?,?,?,?,?,?,datetime('now'))", rows)
    db.execute("commit")
    return len(rows)


def match_parks(db, idx: PlaceIndex) -> int:
    """Park-ish places to the Parks property of the same name, inside or within 300 m of it."""
    rows = []
    parks = [(i, n, s, json.loads(bb), g) for i, n, s, bb, g in db.execute("select id, name, sign_name, bbox, geom from od_parks where bbox is not null")]
    places = [p for p in idx.by_id.values() if p[2] in ("park", "view")]
    for i, n, s, bb, g in parks:
        x0, y0, x1, y1 = bb
        geom = None
        for p in places:
            lat, lng = p[3], p[4]
            if not (y0 - 0.003 <= lat <= y1 + 0.003 and x0 - 0.004 <= lng <= x1 + 0.004):
                continue
            sim = max(name_sim(p[1], n or ""), name_sim(p[1], s or ""))
            if sim < 0.85:
                continue
            geom = geom or json.loads(g)
            d = geom_dist_m(geom, lng, lat)
            if d <= 300:
                rows.append((p[0], "parks", i, round(sim - 0.1 * d / 300, 3), round(d, 1), round(sim, 3)))
    best: dict[str, tuple] = {}
    for r in rows:
        if r[0] not in best or r[3] > best[r[0]][3]:
            best[r[0]] = r
    db.execute("begin immediate")
    db.execute("delete from matches where source='parks'")
    db.executemany("insert or replace into matches values (?,?,?,?,?,?,datetime('now'))", list(best.values()))
    db.execute("commit")
    return len(best)


def run(args) -> None:
    db = connect()
    only = set(args.only.split(",")) if args.only else set(PULLS)
    with Run(db, "opendata", {"only": sorted(only), "refresh_days": args.refresh_days}) as run_:
        done = done_keys(db, "opendata", args.refresh_days)
        prog = Progress("opendata", len(only), every=1)
        for name in PULLS:
            if name not in only or STOP.is_set():
                continue
            if name in done:
                log(f"[opendata] {name}: already downloaded (use --refresh-days to redo)")
                prog.tick()
                continue
            try:
                n = PULLS[name](db)
                if not STOP.is_set():
                    mark(db, "opendata", name, "ok")
                    log(f"[opendata] {name}: {n} records")
            except Exception as e:  # keep going; the next run retries this dataset
                mark(db, "opendata", name, "error", repr(e))
                log(f"[opendata] {name}: ERROR {e!r}")
            prog.tick()
        if not STOP.is_set():
            counts = match_all(db)
            run_.note = f"matches {counts}"
            log(f"[opendata] matches {counts}")
