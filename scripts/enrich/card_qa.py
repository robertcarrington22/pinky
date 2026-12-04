"""card QA: the last check before a place card is shown. It turns a place summary into exactly what
the card displays, then runs presentability and plausibility checks on each piece.

It may only REMOVE (or tidy whitespace and tracking parameters). It never adds data, writes words,
or loosens a gate in summarize.py: Robert (Dec 3) would much rather have less or no data than data
that's wrong or adds nothing. Every removal is recorded with its rule, so the report shows what
each rule costs.

Card rules come from the design canvas (https://claude.ai/artifact/TC4ejzqqCVcKuYWfDuUjEQ, note
"Card rules", Dec 3): a section shows only when its data exists and passes its check, never a
placeholder. The card-qa agent (.claude/agents/card-qa.md) reviews samples by eye and against
the sources, and turns what it finds into new rules here, each with a test in card_qa_test.py.

    python run.py qa                  # every place_summary row -> place_card, out/cards.jsonl, out/card_qa.md
    python card_qa.py --sample 40     # a stratified sample for the agent -> out/card_qa_sample.jsonl
"""

from __future__ import annotations

import argparse
import io
import json
import random
import re
import unicodedata
from collections import Counter, defaultdict
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from core import OUT, Run, connect, fold, host_of, jdump, log, now_iso
from hours import DAYS
from summarize import CITY, GENERIC_NAME, hours_ok, reg_host

# ---------------------------------------------------------------------------------------------- budgets
# The card is 390 pt wide with 20 pt sides: about 40 characters a line in the serif quote, 45 in
# the sans. Longer than this wraps into a block that reads as filler.
QUOTE_MAX, QUOTE_MIN_WORDS = 300, 6
FACT_MAX = 130  # three lines of the sans; "In a 1901 building in the Gansevoort Market Historic District, designed by Trowbridge & Livingston" is 99
STRIP_MIN = 3  # "Food and drink: only with 3 or more photos that pass the photo check" (canvas)
SHARED_IMAGE = 3  # one image on this many different businesses' sites: a stock or template photo
# A chain's own photos shared by its branches are fine for food and drink (Robert, Dec 3: "chain
# photos of food are in play"); "businesses" are registered domains, so baysideny.bonchon.com and
# flushing.bonchon.com are one. A room photo shared by branches shows some other branch's room.
BRANCH_ROLES = {"food", "drink", "product", "logo_art", "logo_badge"}
SHARED_TEXT = 3  # one quote on this many places with different sites: template copy
SHARED_PHONE = 4  # one phone on this many places at different spots: a call center or landlord

# ---------------------------------------------------------------------------------------------- text checks
MOJIBAKE = re.compile(r"Ã[\x80-\xbf]|â€|Â[\xa0-\xbf ]|�|ï¿½|&#\d+;|&[a-z]{2,6};", re.I)
MARKUP = re.compile(r"<[a-z/][^>]*>|\[/?[a-z]+\]|\{\{|\}\}|\\n|\\u[0-9a-f]{4}", re.I)
CONTACT = re.compile(r"https?://|www\.|\.com\b|@[a-z0-9_.]+|\b[\w.+-]+@[\w-]+\.\w+|\(?\b\d{3}\)?[\s.\-]\d{3}[\s.\-]\d{4}\b", re.I)
SEO = re.compile(r"\bbest\b.{0,30}\b(in|near)\b|\bnear (me|you)\b|#1\b|\bnumber one\b|\btop[- ]rated\b|\bvoted\b|"
                 r"\b(5|five)[- ]stars?\b|\breviews?\b|\bdeals?\b|\bcoupons?\b|\bfree delivery\b|\bdiscount\b|"
                 r"\bclick\b|\bcall (us|now|today)\b|\bvisit us\b|\bwelcome to\b|\bcome (on )?(in|by|visit)\b", re.I)
TEMPLATE = re.compile(r"lorem ipsum|your (business|restaurant) name|sample text|this is (a|an|your) (sample|example)|"
                      r"edit this|add your|placeholder|insert (text|description)", re.I)
EMOJI = re.compile("[\U0001F000-\U0001FAFF☀-➿]")  # not U+FE0F alone: "Belgian Shoes™️" is fine
REPEAT = re.compile(r"\b(\w+)\s+\1\b", re.I)
# a doubled small word is a typo ("one of our our properties"); "Lee Lee's", "pom pom hats" are not
REPEAT_WORDS = set("a an the and or of to in on at by for with from our we is are it its this that your you be as".split())
ABBREV_DOT = re.compile(r"\b(St|Ave|Blvd|Rd|Inc|Co|Corp|Ltd|LLC|Jr|Sr|Dr|Mt|Ft|Bros|No|Mr|Mrs|Ms)\.(?=[,;:])")


ZERO_WIDTH = re.compile("[​-‍⁠﻿]")


def tidy(t: str | None) -> str:
    """Whitespace only: zero-width characters out (Sardi's "​ My Sardi's Story…"), runs of
    spaces to one."""
    return " ".join(ZERO_WIDTH.sub("", t or "").split())


def _letters(t: str) -> list[str]:
    return [c for c in t if c.isalpha()]


def text_problem(t: str, name: str = "") -> str | None:
    """Why a sentence the card would show isn't presentable, else None."""
    if not t or not t.strip():
        return "empty"
    if any(unicodedata.category(c) == "Cc" for c in t):
        return "control characters"
    if MOJIBAKE.search(t):
        return "broken characters (mojibake or a leftover entity)"
    if MARKUP.search(t):
        return "markup left in the text"
    if TEMPLATE.search(t):
        return "website template text"
    if EMOJI.search(t):
        return "emoji"
    al = _letters(t)
    if al and sum(c.isupper() for c in al) > 0.4 * len(al) and len(al) > 12:
        return "shouting (mostly capitals)"
    s = t.strip()
    first = re.match(r"[\w'’]+", s)
    lower_brand = first and name and fold(first.group()) == (fold(name).split() or [""])[0]
    if not (s[0].isupper() or s[0].isdigit() or s[0] in "“\"'" or lower_brand):  # "moonbowls is a new approach…"
        return "starts mid-sentence"
    if s.count("(") != s.count(")") or s.count("“") != s.count("”") or s.count('"') % 2:
        return "unbalanced brackets or quotes"
    if re.search(r"[!?.,;:]{2,}", ABBREV_DOT.sub("", s).replace("...", "")) or "  " in t:  # "At Perry St., Cedric…" is fine
        return "doubled punctuation or spaces"
    if any(m.group(1).lower() in REPEAT_WORDS for m in REPEAT.finditer(s)):
        return "a repeated word"
    return None


def low_info(t: str, name: str, category: str) -> bool:
    """A quote that says only the place's name, kind and city ('Joe's Pizza is a pizza restaurant
    in New York.') adds nothing the card doesn't already show."""
    skip = GENERIC_NAME | CITY["words"] | set(fold(name).replace("'", "").split()) | {
        "is", "are", "we", "our", "us", "a", "an", "the", "and", "in", "of", "located", "serving", "serve", "serves",
        "restaurant", "food", "place", "neighborhood", "spot", "since", "with", "for", "to", "from", "at", "it", "its",
        "this", "that", "city", "area", "great", "delicious", "best", "quality", "fresh", "authentic", "amazing",
        "street", "avenue", "st", "ave", "open", "daily", "now", fold(category or "")}
    words = [w for w in re.findall(r"[a-z]+", fold(t)) if w not in skip and len(w) > 2]
    return len(set(words)) < 4


# ---------------------------------------------------------------------------------------------- other checks
TRACKING = re.compile(r"^(utm_|fbclid$|gclid$|mc_|_ga$|igshid$|ref$|ref_src$|si$)", re.I)
TOLL_FREE = {"800", "833", "844", "855", "866", "877", "888"}
IG_HANDLE = re.compile(r"^[A-Za-z0-9._]{1,30}$")
MODERN_IN_DISTRICT = re.compile(r"(?:\b(\d{4}) building|building from (?:around )?(\d{4})).*Historic District", re.I)
IMG_OK = re.compile(r"\.(jpe?g|png|webp|avif|heic)(\?|$)", re.I)


def clean_url(u: str | None) -> str | None:
    """Drop tracking parameters and the fragment; keep everything else as it was."""
    if not u:
        return None
    p = urlsplit(u.strip())
    if p.scheme not in ("http", "https") or not p.netloc:
        return None
    q = urlencode([(k, v) for k, v in parse_qsl(p.query, keep_blank_values=True) if not TRACKING.match(k)])
    return urlunsplit((p.scheme, p.netloc, p.path, q, ""))


def phone_problem(ph: str, chain: bool) -> str | None:
    d = re.sub(r"\D", "", ph or "")[-10:]
    if len(d) != 10:
        return "not 10 digits"
    a, x = d[:3], d[3:6]
    if a[0] in "01" or a[1:] == "11" or x[0] in "01" or x[1:] == "11" or (x == "555" and d[6:8] == "01"):
        return "not a real number"
    if a in TOLL_FREE:
        return None if chain else "a toll-free number for a single place"
    # No area-code-vs-city check: the directory covers the metro (Montclair, Hoboken, Long Island),
    # and on the Dec 3 run a random 25 of the 10,076 phones that rule removed were all real places
    # outside the five boroughs (201 and 973 were 70% of them).
    return None


def hours_problem(h: dict, src: str | None) -> str | None:
    if not hours_ok(h):
        return "doesn't validate"
    spans = [sp for d in DAYS for sp in h[d]]
    if src != "osm" and all(h[d] == [["00:00", "24:00"]] for d in DAYS):
        return "24/7 from a website (usually a template default)"
    for a, b in spans:
        ma, mb = int(a[:2]) * 60 + int(a[3:]), int(b[:2]) * 60 + int(b[3:])
        dur = (mb - ma) % 1440 or 1440
        if dur < 45:
            return "an opening under 45 minutes"
        # about 23 h is an am/pm slip ("11:00-10:00" for 11 am-10 pm, "23:00-22:00"). Real long
        # days: 00:00-23:59 (24 h); a Sunday from 00:00 after an all-night Saturday (Katz's,
        # Veselka); a diner closing before dawn (City Diner 05:30-04:00, Athens Grill 06:00-05:00)
        if 22 * 60 < dur < 1425 and a != "00:00" and mb > 5 * 60:
            return "open about 23 hours (an am/pm slip)"
    return None


def image_problem(u: str | None) -> str | None:
    if not u:
        return "no url"
    if not u.startswith("https://"):
        return "not https (iOS won't load it)"
    if re.search(r"\.svg(\?|$)", u, re.I):
        return "SVG (the app's image view can't draw it)"
    return None


def img_key(u: str) -> str:
    """The image's identity across sizes: host and path, without the query, image-CDN resize
    options (GoDaddy's "/:/rs=w:600") or size suffixes. Not the bare file name: thousands of
    sites have their own "logo.png" or "slideshow_2.jpg"."""
    p = urlsplit(u)
    path = p.path.split("/:/")[0].lower()
    path = re.sub(r"(-\d+x\d+|-scaled|@\dx|_\d{2,4}x\d{0,4})(?=\.\w+$)", "", path)
    return p.netloc.lower().removeprefix("www.") + path


def shared_image(j: dict, ctx: dict) -> str | None:
    """Stock or template (on 3+ businesses' sites), or another branch's room."""
    if j.get("role") == "commons":
        return None
    k = img_key(j.get("url") or "")
    if ctx["image_hosts"].get(k, 0) >= SHARED_IMAGE:
        return f"same image on {SHARED_IMAGE}+ businesses' sites (stock or template)"
    if ctx.get("image_places", {}).get(k, 0) >= 2 and j.get("role") not in BRANCH_ROLES:
        return "a chain's room photo (may be another branch)"
    return None


# ---------------------------------------------------------------------------------------------- the card
def build_card(s: dict, ctx: dict) -> dict:
    """What the card shows, after every check. ctx: cross-place counts from shared_counts()."""
    src = s.get("sources") or {}
    trust = s.get("website_trust") or {}
    chain = bool(trust.get("chain"))
    name, cat = s.get("name") or "", s.get("category") or ""
    dropped = []

    def drop(field, rule, detail=None):
        dropped.append({"field": field, "rule": rule, "detail": (str(detail)[:160] if detail is not None else None)})

    card = {"place_id": s["place_id"], "name": name, "category": cat, "kind": s.get("kind")}

    # ---- website and phone (the action row)
    if s.get("website"):
        u = clean_url(s["website"])
        if u:
            card["website"] = u
        else:
            drop("website", "not a web address", s["website"])
    if s.get("phone"):
        why = phone_problem(s["phone"], chain)
        if not why and ctx["phone_spots"].get(s["phone"], 0) >= SHARED_PHONE and not chain:
            why = f"same number on {SHARED_PHONE}+ places"
        if why:
            drop("phone", why, s["phone"])
        else:
            card["phone"] = s["phone"]

    # ---- instagram: only a handle from the venue's site or a directory (canvas rule)
    ig = s.get("instagram")
    if ig:
        h = re.sub(r"^https?://(www\.)?instagram\.com/", "", str(ig)).strip("/@ ").split("/")[0].split("?")[0]
        if src.get("instagram") not in ("web", "directory", "wikidata"):  # Wikidata's are curated (El Museo: elmuseo)
            drop("instagram", "not from the venue's site or a directory", f"{h} ({src.get('instagram')})")
        elif not IG_HANDLE.match(h) or h.lower() in ("p", "explore", "reel", "stories", "accounts"):
            drop("instagram", "not a handle", ig)
        else:
            card["instagram"] = h

    # ---- hours
    if s.get("hours"):
        why = hours_problem(s["hours"], src.get("hours"))
        if why:
            drop("hours", why, json.dumps(s["hours"])[:120])
        else:
            card["hours"] = s["hours"]

    # ---- booking, order, menu: each its own row, only with a working link to this venue
    links = {}
    b = s.get("booking_url") or {}
    if b:
        if b.get("url") and clean_url(b["url"]):
            links["booking"] = {"url": clean_url(b["url"]), "provider": b.get("provider")}
        else:
            drop("booking", "no link (an id only)", b)
    o = s.get("order_url") or {}
    if o:
        if o.get("url") and clean_url(o["url"]):
            links["order"] = {"url": clean_url(o["url"]), "provider": o.get("provider")}
        else:
            drop("order", "no link", o)
    m = s.get("menu_url")
    if m:
        mu = clean_url(m)
        home = (card.get("website") or "").rstrip("/")
        if not mu:
            drop("menu", "not a web address", m)
        elif mu.rstrip("/") == home or (host_of(mu).removeprefix("www.") == host_of(home).removeprefix("www.")
                                        and urlsplit(mu).path.strip("/") in ("", "index.html", "home")
                                        and not urlsplit(mu).query):  # "?page_id=11116" is a page; a.fronteats.com/ is a menu
            drop("menu", "the home page, not a menu", mu)
        elif "website" not in card and host_of(mu).removeprefix("www.") == host_of(s.get("website") or "").removeprefix("www."):
            drop("menu", "on a site that failed its check", mu)
        else:
            links["menu"] = mu
    seen = set()
    for k in ("booking", "order", "menu"):
        u = links.get(k) if isinstance(links.get(k), str) else (links.get(k) or {}).get("url")
        if u and u in seen:
            drop(k, "same link as another row", u)
            links.pop(k)
        elif u:
            seen.add(u)
    card.update(links)

    # ---- cover and photos
    cover = s.get("cover")
    if cover:
        why = image_problem(cover.get("url")) or shared_image(cover, ctx)
        if why:
            drop("cover", why, cover.get("url"))
        else:
            card["cover"] = {k: cover.get(k) for k in ("url", "role", "credit", "license", "page", "kind", "theme_color") if cover.get(k)}
    strip, keys = [], {img_key(card["cover"]["url"])} if card.get("cover") else set()
    for j in s.get("photo_strip") or []:
        why = image_problem(j.get("url"))
        k = img_key(j.get("url") or "")
        if not why and k in keys:
            why = "same photo as the cover or another in the strip"
        why = why or shared_image(j, ctx)
        if why:
            drop("photos", why, j.get("url"))
            continue
        keys.add(k)
        strip.append({x: j.get(x) for x in ("url", "role", "caption", "alt", "credit", "page")})
    if strip and len(strip) < STRIP_MIN:
        drop("photos", f"fewer than {STRIP_MIN} good photos", len(strip))
    elif strip:
        card["photos"] = strip

    # ---- quote
    q = s.get("quote")
    if q:
        t = tidy(q["text"])
        why = text_problem(t, name)
        if not why and len(t) > QUOTE_MAX:
            why = f"longer than {QUOTE_MAX} characters"
        if not why and len(t.split()) < QUOTE_MIN_WORDS:
            why = "too short to say anything"
        if not why and CONTACT.search(t):
            why = "a link, handle or phone number in the words"
        if not why and SEO.search(t):
            why = "advertising or review language"
        if not why and low_info(t, name, cat):
            why = "says only the name, kind and city"
        if not why and ctx["text_hosts"].get(fold(t), 0) >= SHARED_TEXT:
            why = f"same words on {SHARED_TEXT}+ sites"
        if why:
            drop("quote", why, t[:120])
        else:
            card["quote"] = {"text": t, "credit": q.get("credit"), "url": clean_url(q.get("url"))}

    # ---- Good to know and the small print
    gtk, texts = [], set()
    small = {}
    for f in s.get("facts") or []:
        t = tidy(f.get("text"))
        if f.get("small_print"):
            if f.get("source") == "dohmh":
                small["health"] = {"grade": f.get("grade"), "month": f.get("month"), "credit": f.get("credit")}
            continue
        why = text_problem(t)
        yr = MODERN_IN_DISTRICT.search(t)
        if not why and yr and int(yr.group(1) or yr.group(2)) >= 1960:
            why = "a modern building in a historic district (reads as a landmark, isn't one)"
        if not why and len(t) > FACT_MAX:
            why = f"longer than {FACT_MAX} characters"
        if not why and fold(t) in texts:
            why = "a repeat"
        if why:
            drop("good_to_know", why, t)
            continue
        texts.add(fold(t))
        gtk.append({"text": t, "source": f.get("source")})
    if gtk:
        card["good_to_know"] = gtk

    # ---- sources line: only the sources actually shown
    shown = []
    def add(x):
        if x and x not in shown:
            shown.append(x)
    site = host_of(card.get("website") or "").removeprefix("www.")
    for f in gtk:
        sname = (f["source"] or "").split(":")[0]
        add(CITY["source_names"].get(sname) or {"web": site, "wikidata": "Wikidata", "osm": "OpenStreetMap"}.get(sname))
    if small.get("health"):
        add(CITY["source_names"]["dohmh"])
    if card.get("hours"):
        add(site if (src.get("hours") or "").startswith("web") else "OpenStreetMap")
    if card.get("cover"):
        add("Wikimedia Commons" if card["cover"].get("role") == "commons" else card["cover"].get("credit"))
    if card.get("quote") or card.get("photos"):
        add(site)
    small["sources"] = [x for x in shown if x]
    card["small_print"] = small

    # ---- how full the card is (for the report, not shown)
    rich = sum(bool(card.get(k)) for k in ("cover", "quote", "photos", "hours", "good_to_know"))
    card["fullness"] = "rich" if rich >= 3 else "basic" if rich >= 1 or card.get("website") else "bare"
    if s.get("closed_strength") == "strong":
        card["closed_flag"] = s.get("closed_signals")
    card["dropped"] = dropped
    return card


def shared_counts(rows: list[dict]) -> dict:
    """How many different businesses (registered domains) share each image, quote and phone, and
    how many places show each image."""
    img, imgp, txt, ph = defaultdict(set), defaultdict(set), defaultdict(set), defaultdict(set)
    for s in rows:
        site = reg_host(s.get("website") or "") or s["place_id"]
        for j in [s.get("cover")] + list(s.get("photo_strip") or []):
            if j and j.get("url") and j.get("role") != "commons":
                img[img_key(j["url"])].add(site)
                imgp[img_key(j["url"])].add(s["place_id"])
        if s.get("quote"):
            txt[fold(tidy(s["quote"]["text"]))].add(site)
        if s.get("phone"):
            ph[s["phone"]].add(site)
    return {"image_hosts": {k: len(v) for k, v in img.items() if len(v) > 1},
            "image_places": {k: len(v) for k, v in imgp.items() if len(v) > 1},
            "text_hosts": {k: len(v) for k, v in txt.items() if len(v) > 1},
            "phone_spots": {k: len(v) for k, v in ph.items() if len(v) > 1}}


# ---------------------------------------------------------------------------------------------- run
def run(args) -> None:
    db = connect()
    with Run(db, "qa", {}) as run_:
        db.execute("create table if not exists place_card (place_id text primary key, json text, built_at text)")
        rows = [json.loads(j) for (j,) in db.execute("select json from place_summary")]
        if rows and "website_trust" not in rows[0] and not any("website_trust" in r for r in rows[:2000]):
            log("[qa] place_summary predates the card gates: run summarize first")
            return
        ctx = shared_counts(rows)
        t = now_iso()
        cards = [build_card(s, ctx) for s in rows]
        db.execute("begin immediate")
        db.execute("delete from place_card")
        db.executemany("insert into place_card values (?,?,?)", [(c["place_id"], jdump(c), t) for c in cards])
        db.commit()
        OUT.mkdir(exist_ok=True)
        with io.open(OUT / "cards.jsonl", "w", encoding="utf-8") as f:
            for c in cards:
                f.write(json.dumps(c, ensure_ascii=False) + "\n")
        report(cards, rows)
        run_.note = f"{len(cards)} cards"
        log(f"[qa] {len(cards)} cards -> place_card, out/cards.jsonl, out/card_qa.md")


def report(cards: list[dict], rows: list[dict]) -> None:
    tier = {s["place_id"]: s.get("tier") for s in rows}
    raw = {s["place_id"]: s for s in rows}
    lines = [f"# Card QA ({now_iso()[:16]})", "",
             "What the card shows after the checks, and what each rule removed. Removal only: nothing is added or rewritten.", ""]
    for tr in (3, 2):
        g = [c for c in cards if tier.get(c["place_id"]) == tr]
        if not g:
            continue
        n = len(g)
        lines += [f"## Tier {tr} ({n} places)", "", "| Section | Summary had it | Card shows it | Removed |", "|---|---|---|---|"]
        pairs = [("website", "website"), ("phone", "phone"), ("instagram", "instagram"), ("hours", "hours"),
                 ("booking", "booking_url"), ("menu", "menu_url"), ("order", "order_url"), ("cover", "cover"),
                 ("photos", "photo_strip"), ("quote", "quote"), ("good_to_know", "facts")]
        for k, sk in pairs:
            had = sum(1 for c in g if raw[c["place_id"]].get(sk))
            has = sum(1 for c in g if c.get(k))
            lines.append(f"| {k} | {100 * had / n:.0f}% | {100 * has / n:.0f}% | {had - has if k != 'good_to_know' else '-'} |")
        full = Counter(c["fullness"] for c in g)
        lines += ["", "Fullness: " + ", ".join(f"{k} {100 * v / n:.0f}%" for k, v in full.most_common()), ""]
    rules = Counter((d["field"], d["rule"]) for c in cards for d in c["dropped"])
    ex = defaultdict(list)
    for c in cards:
        for d in c["dropped"]:
            k = (d["field"], d["rule"])
            if len(ex[k]) < 3:
                ex[k].append(f"{c['name']}: {d['detail']}")
    lines += ["## Removed, by rule", "", "| Field | Rule | Places | Examples |", "|---|---|---|---|"]
    for (f, r), v in rules.most_common():
        lines.append(f"| {f} | {r} | {v} | {' · '.join(x.replace('|', '/') for x in ex[(f, r)])} |")
    io.open(OUT / "card_qa.md", "w", encoding="utf-8").write("\n".join(lines) + "\n")


def sample(n: int, seed: int) -> None:
    """A stratified sample for the agent: rich, basic and bare cards across categories, plus cards
    where rules removed the most."""
    db = connect()
    cards = [json.loads(j) for (j,) in db.execute("select json from place_card")]
    tier = dict(db.execute("select id, tier from places"))
    cards = [c for c in cards if tier.get(c["place_id"]) == 3] or cards
    rnd = random.Random(seed)
    by = defaultdict(list)
    for c in cards:
        by[(c["fullness"], c["category"])].append(c)
    pick, keys = [], sorted(by)
    while len(pick) < n * 3 // 4 and any(by.values()):
        for k in keys:
            if by[k] and len(pick) < n * 3 // 4:
                pick.append(by[k].pop(rnd.randrange(len(by[k]))))
    worst = sorted(cards, key=lambda c: -len(c["dropped"]))[: n * 4]
    rnd.shuffle(worst)
    ids = {c["place_id"] for c in pick}
    pick += [c for c in worst if c["place_id"] not in ids][: n - len(pick)]
    with io.open(OUT / "card_qa_sample.jsonl", "w", encoding="utf-8") as f:
        for c in pick:
            f.write(json.dumps(c, ensure_ascii=False) + "\n")
    print(f"{len(pick)} cards -> out/card_qa_sample.jsonl")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--sample", type=int, help="write a stratified sample of N cards for the agent")
    ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()
    if a.sample:
        sample(a.sample, a.seed)
    else:
        run(a)
