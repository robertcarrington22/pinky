"""Opening hours, normalized to the shape of public.place_facts.hours:

    {"mon": [["17:00", "23:00"]], "tue": [], ...}   all seven days; [] = closed that day;
                                                     a close before the open runs past midnight

From OpenStreetMap `opening_hours` (the common subset: weekday ranges, several time spans,
overnight spans, "off", 24/7; rules with months, weeks, holidays or sunrise are skipped) and from
schema.org JSON-LD (`openingHours` strings and `openingHoursSpecification` objects).
Returns None when nothing usable is found. `python hours.py` runs the self-check.
"""

from __future__ import annotations

import re

DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
OSM_DAY = {"mo": 0, "tu": 1, "we": 2, "th": 3, "fr": 4, "sa": 5, "su": 6}
WORD_DAY = {"monday": 0, "mon": 0, "tuesday": 1, "tue": 1, "tues": 1, "wednesday": 2, "wed": 2, "thursday": 3,
            "thu": 3, "thur": 3, "thurs": 3, "friday": 4, "fri": 4, "saturday": 5, "sat": 5, "sunday": 6, "sun": 6,
            "mo": 0, "tu": 1, "we": 2, "th": 3, "fr": 4, "sa": 5, "su": 6}
MONTHS = re.compile(r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b|\bweek\b|\bsunrise\b|\bsunset\b|\bdawn\b|\bdusk\b|\d{4}", re.I)
TIME = r"(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.)?"
SPAN = re.compile(TIME + r"\s*(?:-|–|—|to)\s*" + TIME + r"\+?", re.I)


def _hm(h: str, m: str | None, ap: str | None) -> str | None:
    hh, mm = int(h), int(m or 0)
    ap = (ap or "").lower().replace(".", "")
    if ap == "pm" and hh < 12:
        hh += 12
    elif ap == "am" and hh == 12:
        hh = 0
    if hh > 24 or mm > 59 or (hh == 24 and mm):
        return None
    return f"{hh:02d}:{mm:02d}"


def _spans(s: str) -> list[list[str]] | None:
    out = []
    for m in SPAN.finditer(s):
        a_ap, b_ap = m.group(3), m.group(6)
        if b_ap and not a_ap and int(m.group(1)) <= 12:  # "5-11pm": the open shares the close's half of the day only if it fits
            a = _hm(m.group(1), m.group(2), b_ap)
            b = _hm(m.group(4), m.group(5), b_ap)
            if a and b and a > b and b_ap.lower().startswith("p"):
                a = _hm(m.group(1), m.group(2), "am")
        else:
            a = _hm(m.group(1), m.group(2), a_ap)
            b = _hm(m.group(4), m.group(5), b_ap)
        if not a or not b or a == b and a != "00:00":
            continue
        if b == "00:00":  # closes at midnight: "24:00", as place_facts and parse_ld write it
            b = "24:00"
        out.append([a, b])
    return out or None


def _day_set(sel: str) -> set[int] | None:
    days: set[int] = set()
    for part in re.split(r"\s*,\s*|\s+and\s+|\s*&\s*", sel.strip().lower()):
        if not part:
            continue
        part = part.rstrip(":").strip()
        rng = re.split(r"\s*(?:-|–|—|to|through|thru)\s*", part)
        if len(rng) == 2 and rng[0] in WORD_DAY and rng[1] in WORD_DAY:
            a, b = WORD_DAY[rng[0]], WORD_DAY[rng[1]]
            i = a
            while True:
                days.add(i)
                if i == b:
                    break
                i = (i + 1) % 7
        elif part in WORD_DAY:
            days.add(WORD_DAY[part])
        elif part in ("daily", "everyday", "every day", "mo-su", "7 days"):
            days.update(range(7))
        else:
            return None
    return days or None


def _empty() -> dict[str, list]:
    return {d: [] for d in DAYS}


def parse_osm(s: str | None) -> dict | None:
    if not s:
        return None
    s = s.strip()
    if s.replace(" ", "") == "24/7":
        return {d: [["00:00", "24:00"]] for d in DAYS}
    week = _empty()
    seen = set()
    # "Mo 11:00-23:00, Tu 11:00-23:00" (JSON-LD written like OSM, with commas): a comma right after a
    # time and before a day starts a new rule. "Mo,We 10:00-12:00" (a day list) is left alone.
    s = re.sub(r"(?<=\d)\s*,\s*(?=(?:Mo|Tu|We|Th|Fr|Sa|Su)\b)", "; ", s)
    # "A || B" is a fallback: B fills only the days A left unset (Lilia: the restaurant's evenings,
    # then "|| Mo-Su 07:00-16:00 \"cafe\"" for its café, which must not replace them).
    for fallback, group in enumerate(re.split(r"\s*\|\|\s*", s)):
        _rules(group, week, seen, only_new=bool(fallback))
    return week if seen else None


def _rules(s: str, week: dict, seen: set, only_new: bool) -> None:
    taken = set(seen)
    for rule in re.split(r"\s*;\s*", s):
        rule = re.sub(r'\s*"[^"]*"\s*', " ", rule).strip()  # comments: "restaurant", "kitchen closes 22:00"
        if not rule or MONTHS.search(rule) or re.search(r"\bPH\b|\bSH\b|\[", rule):
            continue
        m = re.match(r"^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)\b(?:\s*-\s*(?:Mo|Tu|We|Th|Fr|Sa|Su)\b)?\s*,?\s*)+)(.*)$", rule, re.I)
        if m:
            days = _day_set(m.group(1).replace(" ", "").rstrip(","))
            rest = m.group(2).strip()
        elif re.fullmatch(r"[\d:\-–,+ ]+|24/7", rule):
            days, rest = set(range(7)), rule
        else:
            continue
        if days is None:
            continue
        if only_new:
            days = days - taken
        if re.fullmatch(r"(off|closed)", rest, re.I):
            for d in days:
                week[DAYS[d]] = []
                seen.add(d)
            continue
        if rest == "24/7" or rest == "00:00-24:00":
            sp = [["00:00", "24:00"]]
        else:
            sp = _spans(rest)
        if not sp:
            continue
        for d in days:
            week[DAYS[d]] = sp  # later rules override earlier ones, as in OSM
            seen.add(d)


def parse_ld(ld: dict | None) -> dict | None:
    """schema.org openingHoursSpecification or openingHours."""
    if not ld:
        return None
    spec = ld.get("openingHoursSpecification")
    if spec:
        specs = spec if isinstance(spec, list) else [spec]
        week, seen = _empty(), set()
        for sp in specs:
            if not isinstance(sp, dict) or sp.get("validFrom") or sp.get("validThrough"):
                continue
            dows = sp.get("dayOfWeek")
            dows = dows if isinstance(dows, list) else [dows]
            o = str(sp.get("opens") or "")[:5]
            c = str(sp.get("closes") or "")[:5]
            span = None
            if re.fullmatch(r"\d{1,2}:\d{2}", o) and re.fullmatch(r"\d{1,2}:\d{2}", c):
                o, c = o.zfill(5), c.zfill(5)
                if o == c == "00:00":
                    span = None  # closed
                elif o == "00:00" and c in ("23:59", "24:00"):
                    span = ["00:00", "24:00"]
                elif o != c:
                    span = [o, "24:00" if c == "00:00" else c]
            for dw in dows:
                key = str(dw or "").rsplit("/", 1)[-1].lower()
                if key in WORD_DAY:
                    d = DAYS[WORD_DAY[key]]
                    seen.add(d)
                    if span and span not in week[d]:
                        week[d] = sorted(week[d] + [span])
        if seen:
            return week
    oh = ld.get("openingHours")
    if oh:
        lines = oh if isinstance(oh, list) else [oh]
        joined = "; ".join(str(x) for x in lines if x)
        r = parse_osm(joined)
        if r:
            return r
        return parse_text(joined)
    return None


def parse_text(s: str) -> dict | None:
    """Loose 'Monday - Friday: 11am - 10pm' lines (JSON-LD written by hand)."""
    week, seen = _empty(), set()
    for m in re.finditer(r"((?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?(?:\s*(?:-|–|to|through|,|&|and)\s*(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?)*)\s*:?\s*"
                         r"((?:" + TIME + r"\s*(?:-|–|—|to)\s*" + TIME + r"(?:\s*,\s*|\s*&\s*|\s+and\s+)?)+|closed)", s, re.I):
        days = _day_set(m.group(1).replace(".", ""))
        if not days:
            continue
        sp = [] if m.group(2).lower() == "closed" else _spans(m.group(2))
        if sp is None:
            continue
        for d in days:
            week[DAYS[d]] = sp
            seen.add(d)
    return week if seen else None


if __name__ == "__main__":
    assert parse_osm("Mo-Fr 09:00-17:00; Sa 10:00-14:00") == {"mon": [["09:00", "17:00"]], "tue": [["09:00", "17:00"]], "wed": [["09:00", "17:00"]], "thu": [["09:00", "17:00"]], "fri": [["09:00", "17:00"]], "sat": [["10:00", "14:00"]], "sun": []}
    assert parse_osm("24/7")["sun"] == [["00:00", "24:00"]]
    assert parse_osm("Mo-Fr 09:00-00:00")["mon"] == [["09:00", "24:00"]]
    assert parse_osm("Mo-Su 11:30-15:00,17:00-02:00; Tu off")["tue"] == []
    assert parse_osm("Mo-Su 11:30-15:00,17:00-02:00")["fri"] == [["11:30", "15:00"], ["17:00", "02:00"]]
    assert parse_osm("Fr-Mo 18:00-23:00")["sun"] == [["18:00", "23:00"]] and parse_osm("Fr-Mo 18:00-23:00")["wed"] == []
    assert parse_osm("11:00-22:00")["wed"] == [["11:00", "22:00"]]
    assert parse_osm("Jan-Mar Mo 10:00-12:00") is None
    assert parse_ld({"openingHoursSpecification": [{"dayOfWeek": ["https://schema.org/Monday", "Tuesday"], "opens": "17:00:00", "closes": "23:00:00"}]})["tue"] == [["17:00", "23:00"]]
    assert parse_ld({"openingHours": ["Mo-Th 17:00-22:00", "Fr-Sa 17:00-23:00"]})["sat"] == [["17:00", "23:00"]]
    assert parse_ld({"openingHours": "Monday - Friday: 11am - 10pm, Saturday: 5pm-11pm"})["sat"] == [["17:00", "23:00"]]
    assert parse_text("Tue-Sun 5-11pm")["fri"] == [["17:00", "23:00"]]
    via = parse_ld({"openingHours": "Mo 11:00-23:00, Tu 11:00-23:00, We 11:00-23:00, Sa 10:00-23:00, Su 10:00-23:00"})
    assert via["mon"] == [["11:00", "23:00"]] and via["sun"] == [["10:00", "23:00"]] and via["thu"] == []
    assert parse_osm("Mo,We 10:00-12:00")["wed"] == [["10:00", "12:00"]]
    print("hours ok")
