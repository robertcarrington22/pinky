"""Hand fixes to the generated neighborhood shapes, applied after build.py.

Run from the repo root:  python scripts/neighborhoods/fixes.py
It rewrites app/src/lib/neighborhoods.data.ts in place and is safe to run twice.

Why (Robert, Dec 5 2026):
- OSM's "Linden Hill" point named the whole East Williamsburg NTA, so Sey Coffee and
  House of Yes read "Linden Hill". South of ~Grand St (Elsewhere on Johnson Ave, the L at Morgan
  and Jefferson) is what people call Bushwick; north of it is East Williamsburg.
- The "DUMBO" cell is really NYC's "Downtown Brooklyn-DUMBO-Boerum Hill" NTA, so
  Henry's End on Henry St read "DUMBO". Brooklyn Heights (west of Court St / Cadman
  Plaza W) and Downtown Brooklyn get their own cells.
- The Brooklyn Heights NTA itself was named "Cobble Hill" (OSM's point), so the
  Promenade read Cobble Hill. Atlantic Ave splits it.

Cuts are straight lines (lat or lng), so each piece is a half-plane clip of the ring.
"""
import json
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / "app" / "src" / "lib" / "neighborhoods.data.ts"
PREFIX = "export const NEIGHBORHOOD_ROWS: [string, string, string, number, number, number[][], string][] = "


def clip(ring: list[float], keep) -> list[float]:
    """Sutherland-Hodgman against one straight edge. keep(x, y) -> signed distance (>= 0 keeps)."""
    pts = [(ring[i], ring[i + 1]) for i in range(0, len(ring), 2)]
    if pts and pts[0] == pts[-1]:
        pts = pts[:-1]
    out = []
    for i, cur in enumerate(pts):
        prev = pts[i - 1]
        dc, dp = keep(*cur), keep(*prev)
        if dc >= 0:
            if dp < 0:
                out.append(cross(prev, cur, dp, dc))
            out.append(cur)
        elif dp >= 0:
            out.append(cross(prev, cur, dp, dc))
    if len(out) < 3:
        return []
    out.append(out[0])
    return [round(v, 5) for p in out for v in p]


def cross(a, b, da, db):
    t = da / (da - db)
    return (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))


def north_of(lat):
    return lambda x, y: y - lat


def south_of(lat):
    return lambda x, y: lat - y


def west_of(lng):
    return lambda x, y: lng - x


def east_of(lng):
    return lambda x, y: x - lng


def clip_all(rings, *edges):
    out = []
    for r in rings:
        for e in edges:
            r = clip(r, e) if r else r
        if r:
            out.append(r)
    return out


def centroid(rings):
    a = cx = cy = 0.0
    for r in rings:
        for i in range(0, len(r) - 2, 2):
            x0, y0, x1, y1 = r[i], r[i + 1], r[i + 2], r[i + 3]
            f = x0 * y1 - x1 * y0
            a += f
            cx += (x0 + x1) * f
            cy += (y0 + y1) * f
    if a == 0:
        return None
    return round(cy / (3 * a), 5), round(cx / (3 * a), 5)


def row(rows, rid):
    return next((r for r in rows if r[0] == rid), None)


def main() -> None:
    text = DATA.read_text(encoding="utf-8")
    head, _, rest = text.partition(PREFIX)
    body = rest.rstrip().rstrip(";")
    rows = json.loads(body)

    # East Williamsburg NTA: south of Johnson Ave joins Bushwick, the rest is East Williamsburg.
    ew = row(rows, "linden-hill-brooklyn")
    if ew:
        cut = 40.7115  # just south of Grand St: Elsewhere on Johnson Ave is Bushwick
        bushwick = row(rows, "bushwick-brooklyn")
        bushwick[5] = bushwick[5] + clip_all(ew[5], south_of(cut))
        lat, lng = centroid(bushwick[5])
        bushwick[3], bushwick[4] = lat, lng
        rings = clip_all(ew[5], north_of(cut))
        lat, lng = centroid(rings)
        rows[rows.index(ew)] = ["east-williamsburg-brooklyn", "East Williamsburg", "Brooklyn", lat, lng, rings, ew[6]]

    # Downtown Brooklyn-DUMBO NTA: DUMBO up top, Brooklyn Heights west of Court St, Downtown east.
    d = row(rows, "dumbo-brooklyn")
    if d and not row(rows, "brooklyn-heights-brooklyn"):
        court, west_top, east_top = -73.9912, 40.7005, 40.6995
        rings = d[5]
        dumbo = clip_all(rings, west_of(court), north_of(west_top)) + clip_all(rings, east_of(court), north_of(east_top))
        heights = clip_all(rings, west_of(court), south_of(west_top))
        downtown = clip_all(rings, east_of(court), south_of(east_top))
        i = rows.index(d)
        new = []
        for rid, name, part in (
            ("dumbo-brooklyn", "DUMBO", dumbo),
            ("brooklyn-heights-brooklyn", "Brooklyn Heights", heights),
            ("downtown-brooklyn-brooklyn", "Downtown Brooklyn", downtown),
        ):
            lat, lng = centroid(part)
            new.append([rid, name, "Brooklyn", lat, lng, part, d[6]])
        rows[i : i + 1] = new

    # The Brooklyn Heights NTA was named for OSM's Cobble Hill point: north of Atlantic Ave
    # is Brooklyn Heights, south of it is Cobble Hill.
    ch = row(rows, "cobble-hill-brooklyn")
    bh = row(rows, "brooklyn-heights-brooklyn")
    if ch and bh and ch[6] == "Brooklyn Heights":
        atlantic = 40.6902
        bh[5] = bh[5] + clip_all(ch[5], north_of(atlantic))
        bh[3], bh[4] = centroid(bh[5])
        ch[5] = clip_all(ch[5], south_of(atlantic))
        ch[3], ch[4] = centroid(ch[5])
        ch[6] = "Cobble Hill"

    rows.sort(key=lambda r: r[0])
    DATA.write_text(head + PREFIX + json.dumps(rows, separators=(",", ":"), ensure_ascii=False) + ";\n", encoding="utf-8")
    print("ok", len(rows), "neighborhoods")


if __name__ == "__main__":
    main()
