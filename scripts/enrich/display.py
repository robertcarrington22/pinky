"""The card's display fields, in the shape the app draws (the canvas's Ledger card, Dec 3).

Pure formatting of what card QA already kept: nothing here adds a fact. Copy rules (canvas): sentence
case, no caps, bold, emoji or exclamation marks; "Oct 2025"; "11 PM", "noon", "midnight"; when a
wording would be ambiguous, leave it out. The "Open · until 11 PM" headline depends on the moment, so
the app computes it from `hours`; this file gives only the static pattern line.
"""
from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit

from core import host_of
from hours import DAYS
from summarize import CITY

APP_LIB = Path(__file__).resolve().parent.parent.parent / "app" / "src" / "lib"

# ---------------------------------------------------------------------------------------------- neighborhood
@lru_cache(maxsize=1)
def _hoods() -> list[tuple]:
    """The app's own neighborhood shapes ([id, name, borough, lat, lng, rings, area]), with a bounding
    box per ring so a lookup tests only the few shapes around a point."""
    f = APP_LIB / CITY["neighborhoods_file"]
    if not f.exists():
        return []
    t = f.read_text(encoding="utf-8")
    rows = json.loads(t[t.index("= [") + 2: t.rindex("]") + 1])
    out = []
    for _id, name, _borough, _lat, _lng, rings, _area in rows:
        for r in rings:
            xs, ys = r[0::2], r[1::2]
            out.append((min(xs), min(ys), max(xs), max(ys), r, name))
    return out


def _inside(x: float, y: float, ring: list) -> bool:
    c = False
    for i in range(0, len(ring) - 2, 2):
        x1, y1, x2, y2 = ring[i], ring[i + 1], ring[i + 2], ring[i + 3]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def neighborhood(lat: float | None, lng: float | None) -> str | None:
    if lat is None or lng is None:
        return None
    for x0, y0, x1, y1, ring, name in _hoods():
        if x0 <= lng <= x1 and y0 <= lat <= y1 and _inside(lng, lat, ring):
            return name
    return None


# ---------------------------------------------------------------------------------------------- kind line
def _title(w: str) -> str:
    return " ".join(p[:1].upper() + p[1:].lower() if p.lower() not in ("and", "of", "the") else p.lower()
                    for p in w.split())


def kind_line(s: dict, hood: str | None) -> str | None:
    """"Italian · West Village": the cuisine in title case, else the kind in sentence case."""
    cu = s.get("cuisine")
    if isinstance(cu, list):
        cu = cu[0] if cu else None
    word = None
    first = re.split(r"[;,]", str(cu))[0] if cu else ""
    if first and "/" not in first:  # the health department's lumps ("Bakery Products/Desserts",
        word = _title(first.replace("_", " ").strip()) or None  # "Coffee/Tea") read as a form: the kind instead
    if not word and s.get("kind"):
        k = str(s["kind"]).replace("_", " ").strip()
        word = k[:1].upper() + k[1:].lower()
    return " · ".join(x for x in (word, hood) if x) or None


# ---------------------------------------------------------------------------------------------- hours
DAYNAME = dict(zip(DAYS, ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"]))


def clock(t: str) -> str:
    h, m = map(int, t.split(":"))
    h %= 24
    if (h, m) == (12, 0):
        return "noon"
    if (h, m) == (0, 0):
        return "midnight"
    return f"{h % 12 or 12} {'AM' if h < 12 else 'PM'}" if m == 0 else f"{h % 12 or 12}:{m:02d} {'AM' if h < 12 else 'PM'}"


def hours_pattern(h: dict) -> str | None:
    """"Weekdays from 7 AM, weekends from 8 AM", "Daily from noon", "From 5 PM, closed Mondays". None
    when the week has no simple shape (the app still shows today's hours)."""
    open_days = [d for d in DAYS if h.get(d)]
    if not open_days:
        return None
    if all(h.get(d) == [["00:00", "24:00"]] for d in DAYS):
        return "Open 24 hours"
    opens = {d: h[d][0][0] for d in open_days}
    closed = [d for d in DAYS if not h.get(d)]
    vals = set(opens.values())
    wk = {opens[d] for d in DAYS[:5] if d in opens}
    we = {opens[d] for d in DAYS[5:] if d in opens}
    parts = []
    if len(vals) == 1:
        parts.append(("Daily from " if not closed else "From ") + clock(vals.pop()))
    elif len(wk) == 1 and len(we) == 1:
        parts.append(f"Weekdays from {clock(wk.pop())}, weekends from {clock(we.pop())}")
    if closed and len(closed) <= 2:
        parts.append(("closed " if parts else "Closed ") + " and ".join(DAYNAME[d] for d in closed))
    return ", ".join(parts) or None


# ---------------------------------------------------------------------------------------------- links
PROVIDER = {"resy": "Resy", "opentable": "OpenTable", "tock": "Tock", "exploretock": "Tock", "sevenrooms": "SevenRooms",
            "doordash": "DoorDash", "toast": "Toast", "toasttab": "Toast", "chownow": "ChowNow", "grubhub": "Grubhub",
            "ubereats": "Uber Eats", "slice": "Slice", "seamless": "Seamless", "caviar": "Caviar", "yelp": "Yelp",
            "square": "Square", "clover": "Clover", "bentobox": "BentoBox", "popmenu": "Popmenu"}


def site_name(u: str | None) -> str | None:
    h = host_of(u or "").removeprefix("www.")
    return h or None


def provider_name(p: str | None, url: str | None) -> str | None:
    """"Resy", or the site's host when the provider has no display name ("their site" is ambiguous)."""
    return PROVIDER.get((p or "").lower()) or site_name(url)


# A "reservations" page as the order link (Dravida: doordash.com/reservations/…) is booking, not pickup
RESERVATION_PATH = re.compile(r"/(reservations?|reserve|book(ing)?|waitlist)(/|$|\?)", re.I)


def menu_rank(u: str) -> int:
    low = u.lower()
    if "cater" in urlsplit(low).path:  # a catering menu only when there's nothing else
        return 4
    return 0 if "dinner" in low else 1 if "menu" in urlsplit(low).path else 3 if urlsplit(low).path.endswith(".pdf") else 2


# ---------------------------------------------------------------------------------------------- words
# One short line on the card (14.5 px Hedvig Letters on a 354 px row holds about 50-60 characters)
ONE_LINE = 60
ARCHITECT = re.compile(r",\s*designed by\s+(.+)$")


def landmark_text(t: str) -> str:
    """The architect stays only when the whole sentence fits one short line, never "Not determined"."""
    m = ARCHITECT.search(t)
    if m and (len(t) > ONE_LINE or re.search(r"not determined|unknown", m.group(1), re.I)):
        return t[: m.start()]
    return t


SENTENCE = re.compile(r"(?<=[.!?])\s+(?=[A-Z“\"'(])")


QUOTE_FLOOR = 40  # characters: shorter than this after a cut says too little to keep


def calm_quote(t: str) -> str | None:
    """No exclamation marks: end at the last full sentence before the one that shouts (never
    mid-sentence), and nothing when what's left is under QUOTE_FLOOR characters."""
    if "!" not in t:
        return t
    keep = []
    for sent in SENTENCE.split(t):
        if "!" in sent:
            break
        keep.append(sent)
    left = " ".join(keep).strip()
    return left if len(left) >= QUOTE_FLOOR else None


def phone_text(p: str) -> str:
    return f"({p[:3]}) {p[3:6]}-{p[6:]}" if re.fullmatch(r"\d{10}", p or "") else p


MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()


def month_text(ym: str | None) -> str | None:
    m = re.fullmatch(r"(\d{4})-(\d{2})", ym or "")
    return f"{MONTHS[int(m.group(2)) - 1]} {m.group(1)}" if m and 1 <= int(m.group(2)) <= 12 else None


# Good to know, in display order: drinks, outdoor tables, the year, the building, price, then the rest
GTK_ORDER = {"sla": 0, "dining_out": 1, "osm": 1, "since": 2, "lpc": 3, "price": 4}


def gtk_rank(f: dict) -> int:
    src = (f.get("source") or "").split(":")[0]
    t = f.get("text") or ""
    if t.startswith("Here since"):
        return GTK_ORDER["since"]
    if re.search(r"\(\$+\)", t):
        return GTK_ORDER["price"]
    if src == "osm" and not t.lower().startswith("tables"):
        return 5
    return GTK_ORDER.get(src, 5)


# What each source vouches for, in the small print ("drinks: NY State Liquor Authority")
LABEL = {"sla": "drinks", "dining_out": "outdoor tables", "lpc": "building", "nyc_parks": "park"}


def fact_label(f: dict) -> str:
    src = (f.get("source") or "").split(":")[0]
    t = f.get("text") or ""
    if src in LABEL:
        return LABEL[src]
    if t.startswith("Here since"):
        return "year"
    if re.search(r"\(\$+\)", t):
        return "price"
    if t.lower().startswith("tables"):
        return "outdoor tables"
    return "details"
