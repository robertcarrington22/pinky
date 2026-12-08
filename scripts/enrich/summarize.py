"""Stages `summarize` and `coverage`.

summarize: one row per place in place_summary, the best value of each field across sources and
the source it came from, exported to out/place_summary.csv and out/place_summary.jsonl. Also
out/closed_candidates.csv: places that look closed or dead (for private.retier_pois() later).

coverage: the share of places with each summary field, overall, by tier and by category
(only places some stage has looked at, unless --all-places).
"""

from __future__ import annotations

import csv
import html
import io
import json
import re
import sqlite3
import zlib
from collections import Counter, defaultdict

from core import OUT, STOP, Progress, Run, connect, fold, host_of, jdump, log, now_iso
from hours import parse_ld, parse_osm, parse_text
from photos import _key, basename, image_info, judge, logo_kind, pick, site_pages, theme_color
from web import CLOSED_TEXT, ISP_BLOCK, NO_FETCH, PARK_HOSTS, RAW_DB, UNREAD

FIELDS = ["website", "website_trust", "quote", "facts", "photo", "site_image", "cover", "photo_strip", "logos", "theme_color", "blurb", "opened_year", "built_year", "hours", "price_range", "cuisine",
          "booking_url", "menu_url", "order_url", "phone", "email", "instagram", "tiktok", "health_grade",
          "liquor", "outdoor_seating", "landmark", "wikipedia_url", "wikidata_id", "website_status",
          "wheelchair", "diet", "gift_url", "events_url", "park"]
BOOK_ORDER = ["resy", "opentable", "tock", "sevenrooms", "yelp", "tablein", "resos", "bookenda", "dojo"]
ORDER_ORDER = ["toast", "chownow", "owner", "square", "clover", "slice", "menufy", "popmenu", "bentobox",
               "beyondmenu", "seamless", "grubhub", "ubereats", "doordash", "caviar"]
STATUS = {"ok": "ok", "dead": "dead", "parked": "parked", "empty": "ok", "redirected": "redirected",
          "broken_link": "broken_link", "server_error": "unreachable",
          "redirected_platform": "redirected", "platform": "platform", "blocked": "blocked", "timeout": "unreachable",
          "error": "unreachable", "robots_disallowed": "blocked", "robots_5xx": "unreachable",
          "rate_limited": "unreachable",
          "isp_blocked": "unsafe"}

# ---------------------------------------------------------------------------------------------- data gates
# Robert (Dec 3 card audit): places with thin or bad data never show made-up or poor data. A card
# uses the venue's site only when the site is trusted; a quote, hours and phone pass their own
# gates; "Good to know" facts are plain sentences, each from a named source.

# The launch city. City facts live here and nowhere else in this file (CLAUDE.md, "Beyond New York").
CITY = {"name": "New York", "state": "NY",
        "zips": ((10001, 10282), (10301, 10314), (10451, 10475), (11004, 11005), (11101, 11109),
                 (11201, 11256), (11351, 11697)),
        # words of the city's own names: on every local page, so they never identify a place
        "words": set("new york nyc ny manhattan brooklyn queens bronx staten island".split()),
        # how the card's small print names the city's own sources
        "source_names": {"dohmh": "NYC Health", "sla": "NY State Liquor Authority", "lpc": "NYC Landmarks",
                         "dining_out": "Dining Out NYC", "nyc_parks": "NYC Parks"},
        # the app's neighborhood shapes (app/src/lib), for the card's "Italian · West Village" line
        "neighborhoods_file": "neighborhoods.data.ts"}
STATES = {"AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California", "CO": "Colorado",
          "CT": "Connecticut", "DE": "Delaware", "DC": "District of Columbia", "FL": "Florida", "GA": "Georgia",
          "HI": "Hawaii", "ID": "Idaho", "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas",
          "KY": "Kentucky", "LA": "Louisiana", "ME": "Maine", "MD": "Maryland", "MA": "Massachusetts",
          "MI": "Michigan", "MN": "Minnesota", "MS": "Mississippi", "MO": "Missouri", "MT": "Montana",
          "NE": "Nebraska", "NV": "Nevada", "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico",
          "NY": "New York", "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma",
          "OR": "Oregon", "PA": "Pennsylvania", "RI": "Rhode Island", "SC": "South Carolina", "SD": "South Dakota",
          "TN": "Tennessee", "TX": "Texas", "UT": "Utah", "VT": "Vermont", "VA": "Virginia", "WA": "Washington",
          "WV": "West Virginia", "WI": "Wisconsin", "WY": "Wyoming"}
BIG_CITIES = ("miami", "los angeles", "chicago", "houston", "philadelphia", "phoenix", "san antonio", "san diego",
              "dallas", "austin", "san francisco", "seattle", "denver", "boston", "nashville", "las vegas", "atlanta",
              "new orleans", "detroit", "orlando", "tampa", "charlotte", "baltimore", "pittsburgh", "toronto")
# Words that say nothing about which place a name is.
GENERIC_NAME = set("the and of a an at on in by restaurant restaurants bar bars lounge cafe coffee deli delicatessen "
                   "grill grille kitchen pizzeria pizza shop store inc llc corp co nyc ny".split())
SPAM = re.compile(r"\b(slot gacor|gacor|togel|judi|maxwin|situs|slot ?88|slot online|bandar|viagra|cialis|"
                  r"replica (bags|watches)|payday loans?|online pharmacy|essay writing)\b", re.I)
SPAM_WEAK = re.compile(r"\b(casino|poker|sportsbook|betting|jackpot|escort|slots?|porn|xxx)\b", re.I)
# Not the venue's page at all: a login wall, or a host that lists or hosts other people's things.
LOGIN = re.compile(r"(/wp-login|/wp-admin|/login|/signin|/sign-in|/sign_in|/account/login|/users/sign_in)\b", re.I)
LOGIN_TITLE = re.compile(r"^\s*(log ?in|sign ?in|login)\b", re.I)
NOT_VENUE = re.compile(r"(^|\.)(barfinder|gyazo|menuorg|meetup|allmenus|menupages|zmenu|sirved|restaurantji|menuism|"
                       r"singleplatform|yellowpages|manta|mapquest|nextdoor|linktr|eventbrite|beacons|bio\.link)\.", re.I)
# Site builders: each subdomain is its own venue's site (pumpsbar.wixsite.com), never one chain.
BUILDER = re.compile(r"\.(wixsite\.com|weebly\.com|squarespace\.com|godaddysites\.com|business\.site|carrd\.co|blogspot\.com|"
                     r"wordpress\.com|square\.site|webflow\.io|netlify\.app|vercel\.app|myshopify\.com|tumblr\.com)$", re.I)
PHONE_TEXT = re.compile(r"\(?\b\d{3}\)?[\s.\-]*\d{3}[\s.\-]*\d{4}\b")
ERROR_PAGE = re.compile(r"fresh out of that page|page not found|404 (error|not found|page)|^\s*(error|404|not found)\b|"
                        r"page (you are|you're) looking for|page you requested|(page|site) (does not|doesn't|no longer) exists?|"
                        r"under construction|domain (is )?for sale|buy this domain|account (has been )?suspended|"
                        r"website (has )?expired|default web ?(site )?page|welcome to nginx|index of /|coming soon", re.I)
ERROR_PATH = re.compile(r"/(404|error|not-found|page-not-found)(\.html?)?/?$", re.I)
ADDRESS = re.compile(r"\b([A-Z]{2})\s+(\d{5})(?:-\d{4})?\b")


ABBREV = {"street": "st", "avenue": "ave", "saint": "st", "brothers": "bros", "company": "co"}


def _toks(s: str) -> list[str]:
    return [ABBREV.get(w, w) for w in re.split(r"[^a-z0-9]+", fold((s or "").replace("'", "").replace("’", "")))
            if len(w) >= 2]


def reg_host(url: str) -> str:
    """locations.sonicdrivein.com -> sonicdrivein.com (two labels; enough for chain counting), but
    pumpsbar.wixsite.com stays whole (a site builder's subdomain is one venue's site)."""
    h = host_of(url or "").removeprefix("www.")
    return h if BUILDER.search(h) else ".".join(h.split(".")[-2:])


def name_matches(name: str, texts: list[str], url: str) -> bool:
    """The venue's name, loosely, in the site's title, og:site_name or JSON-LD name, or as the domain
    ('Anthony' -> a San Antonio dance studio and 'Astor Lounge' -> a liquor store fail)."""
    toks = _toks(name)
    dist = [w for w in toks if w not in GENERIC_NAME]
    hay = set(_toks(" ".join(t for t in texts if t)))
    flat_hay = "".join(_toks(" ".join(t for t in texts if t)))
    host = "".join(_toks(host_of(url or "").removeprefix("www.").rsplit(".", 1)[0]))
    has = lambda w: w in hay or w.rstrip("s") in hay or (len(w) >= 5 and w in flat_hay) or (len(w) >= 4 and w in host)
    if dist:
        # Lenient (Robert, Dec 3): half the name's own words, one of them 4+ letters ("John's
        # Pizzeria - UWS" -> johnspizzerianyc.com). Wholly other names still fail.
        hit = [w for w in dist if has(w)]
        if len(hit) == len(dist) or (2 * len(hit) >= len(dist) and any(len(w) >= 4 for w in hit)):
            return True
    for flat in {"".join(dist), "".join(toks)}:
        if len(flat) >= 5 and (flat in flat_hay or flat in host):
            return True
    return False


def in_city(state: str, z: str) -> bool:
    return state == CITY["state"] and any(a <= int(z) <= b for a, b in CITY["zips"])


# Not the venue's own site, found among the directory links our bot couldn't read (Dec 8): listing and
# directory pages, marketplaces, news stories, short and QR links, resellers, rep pages, test pages.
NOT_SITE = re.compile(r"(^|\.)(businessfinder\.[a-z]+\.com|nydailynews\.com|silive\.com|patch\.com|amsterdamnews\.com|"
                      r"etsy\.com|ebay\.com|ebaystores\.com|groupon\.com|eventseeker\.com|zipweb\.com|t\.co|bit\.ly|"
                      r"tinyurl\.com|qrco\.de|qrcodes\.pro|amazonaws\.com|dandb\.com|pr\.business|cortera\.com|"
                      r"whitepages\.com|parkopedia\.com|usdirectory\.com|us-yellow\.com|flickr\.com|canva\.com|"
                      r"chamberofcommerce\.com|opendi\.us|finduslocal\.com|brownbook\.net|freesalondirectory\.com|"
                      r"cafecityguide\.website|clubplanet\.com|globaltennisnetwork\.com|artnet\.com|bing\.com|"
                      r"loopnet\.com|delivery\.com|order\.online|order\.store|seamlessweb\.com|uber\.com|"
                      r"menugate\.com|absolutemenu\.com|themenustar\d*\.com|producemarketguide\.com|"
                      r"telefloristonline\.com|ticketleap\.com|curtaincalltickets\.com|schedulicity\.com|"
                      r"youravon\.com|avon\.com|avonrepresentative\.com|goherbalife\.com|yextengtest\.com|"
                      r"bar-search\.com|food-places\.com|bzlnk\.com|chinesefoodmap\.com|everyrestaurantinthecity\.com|"
                      r"momentfeed\.com|eventful\.com|citysmart\.info|cityvoter\.com|rymaps\.xyz)$|"
                      r"^wordpress\.com$", re.I)


def directory_site(web: dict) -> str | None:
    """The website the directory lists, for a place whose site we couldn't read: it refused our bot
    (403, robots.txt), kept asking us to slow down, timed out or errored. Robert (Dec 8): those sites
    probably work fine for a person, so the card still links to it (the Website button), and nothing
    else comes from it. Not a platform or directory page, and not a host another of the directory's
    links found dead, parked or flagged unsafe (`bad_host`, set in run())."""
    if web.get("site_status") not in UNREAD or web.get("bad_host"):
        return None
    u = web.get("url") or ""
    h = host_of(u).removeprefix("www.")
    if not h or NO_FETCH.search(h) or NOT_VENUE.search(h) or NOT_SITE.search(h) or PARK_HOSTS.search(h) or ISP_BLOCK.search(h):
        return None
    return u


# Words a place's name shares with thousands of others: a domain carrying only these doesn't name it
# ("Tompkins Park" on nycgovparks.org, "Johnny's Fried Chicken" on johnsfriedchicken.com).
PLACE_WORDS = GENERIC_NAME | set("park parks garden gardens playground field square plaza beach center centre museum "
                                 "theatre theater theatres theaters cinema cinemas movies hotel inn suites market "
                                 "gallery church school library chicken fried burger burgers wines wine spirits liquor "
                                 "liquors nails salon hair beauty spa barber cleaners laundromat pharmacy gym fitness "
                                 "studio food foods bakery bagels bagel tacos taco sushi halal thai chinese wok".split())
# What a venue's domain adds around its name (pinkmetalbk.com, eatlartusi.com, jimmyspizzeriabronx.com).
DOMAIN_FILLER = sorted({w for w in CITY["words"] | PLACE_WORDS | set(
    "newyork lic usa eat eats dine get visit official online order menu the and inc llc group hospitality house "
    "pub tavern bistro trattoria ristorante cuisine express shoppe boutique jewelers jewelry florist florists flowers "
    "irish italian mexican peruvian indian french japanese korean greek turkish spanish cuban caribbean jamaican "
    "american dominican colombian ecuadorian halal kosher vegan jewels togo home".split()) if len(w) >= 3},
                       key=len, reverse=True)
SUBDOMAIN = {"www", "shop", "order", "locations", "location", "stores", "store", "m", "en", "home"}
SECOND_LEVEL = {"com", "co", "net", "org", "gov", "edu", "ac"}  # kidspot.com.au
DOMAIN_ENDS = ("usa", "nyc", "ny", "bk", "bx", "si", "li", "us")


def site_named(name: str, url: str) -> bool:
    """Does the domain carry the place's name? Robert (Dec 8): a directory's link to a site we couldn't
    read is the card's Website only if it does (a wrong business's site is worse than none; some good
    links go too). Each of the name's words (and the words joined, "&" as "and") is taken out of the
    domain, then filler (nyc, bk, eat, pizza...): what's left must be 3 letters or fewer, and a word
    of the name's own must have been there. An acronym domain passes only as the whole name's
    initials ("American Museum of Natural History" amnh.org), never part of it (kfc.com is not
    "J.F. Kennedy Fried Chicken")."""
    h = host_of(url or "").lower().removeprefix("www.")
    if BUILDER.search("." + h):
        labels = h.split(".")[:1]  # mikehallstudio.wordpress.com: the venue's own part
    else:
        labels = [x for x in h.split(".")[:-1] if x not in SUBDOMAIN and x not in SECOND_LEVEL]
    label = re.sub(r"[^a-z0-9]", "", fold("".join(labels)))
    toks = _toks((name or "").replace("&", " and "))
    if not label or not toks:
        return False
    words = [w for w in toks if w not in ("and", "of", "the", "at", "by", "on", "in", "a", "an")]
    if len(label) <= 4 and "".join(w[0] for w in words) == label:
        return True
    forms = {"".join(toks), "".join(words)} | {v for w in toks for v in (w, w.rstrip("s"), {"st": "saint"}.get(w, w),
                                                                           {"st": "street"}.get(w, w))}

    def named(label: str) -> bool:
        rest, own = label, False
        # longest first, the name's words and the filler together ("theatre" goes before "the" can split it)
        for f in sorted({f for f in forms if len(f) >= 3 or f == label} | set(DOMAIN_FILLER), key=len, reverse=True):
            if f in rest:
                rest = rest.replace(f, " ")
                if f in forms:
                    own = own or (f not in PLACE_WORDS | CITY["words"] or len(f) >= 5 and f == "".join(toks))
        return own and len(rest.replace(" ", "")) <= 3

    # a city ending comes off whole, never from inside a word: pinkmetalbk.com, gamehausny.com (DivaNY keeps its own)
    ends = [label[: -len(e)] for e in DOMAIN_ENDS if len(label) > len(e) + 2 and label.endswith(e)]
    return any(named(x) for x in [label] + ends[:1])


def site_trust(p: dict, web: dict, ex: dict, osm: dict | None, phones: list[str], text=lambda: "") -> dict:
    """Is this site the venue's, and which of its pieces may the card use?

    Robert (Dec 3): "one small addition to the card makes a huge difference", so a site is used
    unless it is clearly not this place. "ok" False (no Website button, nothing from the site) only
    when it doesn't load, is parked, a platform, a directory or a login wall, is hijacked (spam), or
    is plainly another business: the name is not in its title, site name, domain or text AND none
    of the place's phone numbers is on it. Weak spots drop only the piece they touch ("drop"):
    error-page or chain wording drops the quote; another city or state named drops the quote, hours
    and phone (another branch's). A site shared by 2+ spots keeps its hours and phone off the card."""
    why, drop = [], {"quote": [], "hours": [], "phone": []}
    url = web.get("final_url") or web["url"]
    og = ex.get("og") or {}
    ld = ex.get("jsonld") or {}
    title, site_name = ex.get("title") or "", og.get("og:site_name") or ""
    desc = (ex.get("meta") or {}).get("description") or og.get("og:description") or ""
    head = web.get("head") or ""
    spots = web.get("host_places") or 0
    chain = spots >= 5 or bool(osm and (osm.get("brand") or osm.get("brand:wikidata")))
    if STATUS.get(web.get("site_status") or "") != "ok":
        why.append(f"status {web.get('site_status')}")
    elif NOT_VENUE.search(host_of(url)):
        why.append("directory or host page")
    elif LOGIN.search(url) or LOGIN_TITLE.search(title):
        why.append("login page")
    elif ERROR_PATH.search(url) or re.match(r"\s*(404|error\b|page not found|not found)", title, re.I):
        why.append("error page")  # the link itself lands on an error page (Sonic's store-7060 /404)
    if not why:
        top = " ".join((title, site_name, desc))
        if SPAM.search(top + " " + head) or SPAM_WEAK.search(title) or len({m.lower() for m in SPAM_WEAK.findall(top + " " + head)}) >= 3:
            why.append("spam or gambling")
    if not why:
        names = [title, site_name, og.get("og:title") or "", as_str(ld.get("name")) or ""]
        if not name_matches(p["name"], names, url):
            page = text()
            on_page = {re.sub(r"\D", "", m)[-7:] for m in PHONE_TEXT.findall(page + " " + head)}
            on_page |= {re.sub(r"\D", "", x or "")[-7:] for x in [as_str(ld.get("telephone"))] + list((ex.get("links") or {}).get("phones") or [])}
            phone_hit = any(ph and ph[-7:] in on_page for ph in phones)
            # The page's text counts only for a name with a word of its own ("New York New York" is on every page here).
            own_words = [w for w in _toks(p["name"]) if w not in GENERIC_NAME and w not in CITY["words"]]
            if not phone_hit and not (own_words and name_matches(p["name"], names + [page[:20000]], "")):
                why.append("another business (name and phone not on site)")
    if not why:
        if ERROR_PAGE.search(title) or ERROR_PAGE.search(desc) or ERROR_PAGE.search(site_name):
            drop["quote"].append("error or placeholder text")
        if chain:
            drop["quote"].append("chain brand page")
        # Another city or state: in the title or site name, in a JSON-LD address, or (not for chains,
        # whose pages list every branch) street addresses that are all outside the city.
        own = fold(p["name"])
        top = fold(" ".join((title, site_name)))
        other = [n for ab, n in STATES.items() if ab != CITY["state"] and fold(n) in top and fold(n) not in own]
        other += [ab for ab in STATES if ab != CITY["state"] and re.search(rf",\s*{ab}(\s+\d{{5}}|\s*$|\s*[|\-–])", title + " " + site_name)]
        other += [c for c in BIG_CITIES if re.search(rf"\b{c}\b", top) and c not in own]
        addr = ld.get("address") if isinstance(ld.get("address"), dict) else {}
        reg = str(addr.get("addressRegion") or "").strip()
        if reg and fold(reg) not in (fold(CITY["state"]), fold(STATES[CITY["state"]])) and len(reg) <= 20:
            other.append(reg)
        if not chain:
            found = ADDRESS.findall(" ".join((desc, head)))
            if found and not any(in_city(st, z) for st, z in found if st in STATES):
                other.append(" ".join(f"{st} {z}" for st, z in found[:2]))
        if other:
            o = "other city: " + ", ".join(dict.fromkeys(other[:3]))
            for k in ("quote", "hours", "phone"):
                drop[k].append(o)
        if spots >= 2 or chain:
            for k in ("hours", "phone"):
                drop[k].append(f"site shared by {spots} spots")
    return {"ok": not why, "chain": chain, "shared": spots >= 2 or chain, "why": why,
            "drop": {k: v for k, v in drop.items() if v}}


BOILER = re.compile(r"online ordering|order online|order (food )?(for )?(pickup|delivery)|view (the|our) menu|menu,? hours|"
                    r"hours,? (and )?(location|directions)|official (web)?site|welcome to (the |our )?(official )?(web)?site|"
                    r"just another wordpress|powered by|lorem ipsum|skip to|all rights reserved|copyright|click here|"
                    r"call (us )?(now|today)|book (a table|now|online)|make a reservation|doordash|grubhub|uber ?eats|"
                    r"seamless|chownow|near (me|you)\b|top[- ]rated|\#1\b|coupon|promo code|\bdeals?\b", re.I)
ABBR = re.compile(r"(\b(st|ave|blvd|rd|dr|mr|mrs|ms|no|inc|co|jr|sr|vs|etc|approx)|\b[A-Z])\.$", re.I)


def sentence_cut(t: str, lo: int = 40, hi: int = 300) -> str | None:
    """The longest start of t that ends a sentence and is lo..hi characters long, else None."""
    t = t.rstrip()
    if t.endswith(("...", "…")):
        t = t.rstrip(".… ")  # truncated by the site: its last sentence is incomplete
        t = t[:t.rfind(" ")] if " " in t else t
    best = None
    for m in re.finditer(r"[.!?](?=\s|$)", t):
        e = m.end()
        if e > hi:
            break
        if e >= lo and not ABBR.search(t[:e]):
            best = e
    return t[:best].strip() if best else None


def quote_of(cands: list[tuple[str | None, str]], name: str, title: str) -> dict | None:
    """The venue's own words for the card: from its trusted site only (never Wikidata), 40 to 300
    characters cut at a sentence end, not ordering-page or SEO boilerplate."""
    for text, source in cands:
        t = html.unescape(" ".join((text or "").split()))
        if not t or "|" in t or BOILER.search(t) or SPAM.search(t) or ADDRESS.search(t):
            continue
        if re.search(r"\(?\d{3}\)?[ .\-]\d{3}[ .\-]\d{4}", t) or sum(c.isupper() for c in t) > 0.5 * sum(c.isalpha() for c in t):
            continue
        if fold(t).strip(" .!") in (fold(name), fold(title)):
            continue
        q = sentence_cut(t)
        if q and len(q.split()) >= 6 and q.count(",") <= len(q.split()) / 3:
            return {"text": q, "source": source}
    return None


def hours_ok(h: dict | None) -> dict | None:
    """Hours the card can show, else None (no hours row, never "Hours unknown"): each day once with
    at most 3 spans, none repeated, each opening != closing (overnight 12:00-04:00 is fine), at least
    one open day, and no two spans of a day overlapping."""
    if not h or set(h) != {"mon", "tue", "wed", "thu", "fri", "sat", "sun"}:
        return None
    if not any(h.values()):
        return None
    for spans in h.values():
        if len(spans) > 3 or len({tuple(x) for x in spans}) != len(spans):
            return None
        for a, b in spans:
            if a == b or not re.fullmatch(r"\d\d:\d\d", a) or not re.fullmatch(r"\d\d:\d\d", b):
                return None
        same_day = sorted((a, b) for a, b in spans if b > a)
        if any(same_day[i][1] > same_day[i + 1][0] for i in range(len(same_day) - 1)):
            return None
    return h


MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
         "November", "December"]
PRICE = {"$": "Inexpensive ($)", "$$": "Mid-priced ($$)", "$$$": "Pricey ($$$)", "$$$$": "Very expensive ($$$$)"}
NO_ARCHITECT = re.compile(r"not determined|unknown|\(or\)|\?|attributed|various|none", re.I)


def good_to_know(s: dict, src: dict, b, dining_types: set[str], osm: dict | None, landmark_kinds: dict) -> list[dict]:
    """Plain sentences that answer a question you'd ask before going, each from a named source.
    Robert (Dec 3) replaced the keyword chips ("Grade A", "Full bar", "Built 1889") with these.
    Nothing true of almost every place. The health inspection comes last, marked small_print: the
    card shows it in the small print with the sources, not as a Good to know line."""
    out = []
    if s.get("category") in ("food", "bar", "coffee", "music", "view"):
        if s.get("liquor") == "full_bar":
            out.append({"text": "Beer, wine and spirits", "source": "sla"})
        elif s.get("liquor") == "beer_wine":
            out.append({"text": "Beer and wine only", "source": "sla"})
    if dining_types:
        where = " and ".join(x for x, k in (("on the sidewalk", "Sidewalk"), ("in the street", "Roadway")) if k in dining_types)
        out.append({"text": f"Tables outside {where}", "source": "dining_out"})
    elif osm and osm.get("outdoor_seating") == "yes":
        out.append({"text": "Tables outside", "source": "osm"})
    y = s.get("opened_year")
    if y and src.get("opened_year") in ("web:jsonld", "web:text", "wikidata") and 1600 <= y <= int(now_iso()[:4]):
        out.append({"text": f"Here since {y}", "source": src["opened_year"]})
    lm = landmark_kinds
    if lm.get("scenic"):
        out.append({"text": "A designated scenic landmark", "source": "lpc"})
    elif lm.get("individual") or lm.get("district"):
        built = str(b[0]) if b and b[0] else ""
        yr = year_of(built)
        circa = bool(re.match(r"\s*(c\.|ca\.|circa|about)", built, re.I))
        # "Arthur H. Bowditch (arch.), George H. Fuller Co. (builder)" -> the architect alone
        arch = None
        if b and b[1] and not NO_ARCHITECT.search(b[1]):
            parts = [x.strip() for x in b[1].split(",") if x.strip()]
            named = [x for x in parts if re.search(r"\(arch", x, re.I)] or [x for x in parts if "(" not in x]
            arch = re.sub(r"\s*\(arch[^)]*\)", "", ", ".join(named[:2])).strip() or None
            arch = arch if arch and len(arch) <= 50 and "(" not in arch else None
        by = f", designed by {arch}" if arch else ""
        if lm.get("individual"):
            t = "A designated landmark" + (f", built {'around ' if circa else 'in '}{yr}" if yr else "") + by
        else:
            dist = lm["district"]
            if yr and not circa:
                t = f"In {'an' if 1800 <= yr <= 1899 else 'a'} {yr} building in the {dist}{by}"
            elif yr:
                t = f"In a building from around {yr} in the {dist}{by}"
            else:
                t = f"In the {dist}{by}"
        out.append({"text": t, "source": "lpc"})
    pr = (s.get("price_range") or "").strip()
    if pr in PRICE:
        out.append({"text": PRICE[pr], "source": src.get("price_range")})
    hg = s.get("health_grade")
    if hg and re.match(r"\d{4}-\d{2}", str(hg.get("date") or "")):
        yy, mm = hg["date"][:4], int(hg["date"][5:7])
        # Not a Good to know line (Robert, Dec 3): the card's small print, beside the sources.
        out.append({"text": f"Health inspection: {hg['grade']} · {MONTH[mm - 1]} {yy}", "source": "dohmh",
                    "small_print": True, "grade": hg["grade"], "month": f"{yy}-{mm:02d}", "credit": "NYC Health"})
    return out


# The card's cover, first that exists wins. Robert (Dec 3) hasn't decided whether the venue's logo
# art goes before or after the Commons photo: change it here, nowhere else.
#   site_photo  the venue's best room photo, else food, else drink (photos.py; a shop: product
#               before food; a museum, venue or park: room only)
#   logo_art    a full-width, opaque logo graphic: shown full-bleed like a photo (mockup 1a)
#   commons     the licensed Wikimedia Commons photo
#   logo_badge  a small or transparent logo: centered on a tint of theme_color, never cropped (1b)
COVER_ORDER = ("site_photo", "logo_art", "commons", "logo_badge")


def site_logos(found: list[dict], ex: dict, web: dict, raw) -> dict[str, dict]:
    """The venue's best logo of each kind ("art", "badge"). Size and transparency come from bytes we
    already hold (the cover web.py stored, often og:image, which is often the logo); nothing is fetched."""
    cands = [dict(c) for c in found[:6]]
    cov = (ex.get("cover") or {}).get("url")
    if cov and judge({"src": cov})["role"] == "logo" and not any(_key(c["src"]) == _key(cov) for c in cands):
        ext = basename(cov)[1]
        cands.append({"src": cov, "kind": logo_kind(ext), "ext": ext, "w": None, "h": None, "alpha": None,
                      "page": web.get("final_url") or web["url"], "from_og": True, "score": 1.0})
    if raw is not None and cands:
        bodies = {_key(u): b for u, b in raw.execute("select url, body from raw where site=? and kind='cover'", (web["url"],))}
        for c in cands:
            b = bodies.get(_key(c["src"]))
            if b:
                w, h, alpha = image_info(zlib.decompressobj().decompress(b, 400_000))
                c.update(w=w or c["w"], h=h or c["h"], alpha=alpha, sized_from="bytes")
                c["kind"] = logo_kind(c["ext"], c["w"], c["h"], alpha)
    best: dict[str, dict] = {}
    for c in sorted(cands, key=lambda c: -c["score"]):
        best.setdefault(c["kind"], c)
    return best


def site_theme_color(ex: dict, web: dict, raw) -> str | None:
    """<meta name="theme-color">: the badge's tint until a pixel read is approved. From the parsed
    page (web runs after Dec 3) or the stored home page."""
    c = (ex.get("meta") or {}).get("theme-color")
    if c:
        return theme_color(f'<meta name="theme-color" content="{c}">'.encode())
    if raw is not None:
        r = raw.execute("select body from raw where site=? and kind='home' limit 1", (web["url"],)).fetchone()
        if r:
            return theme_color(zlib.decompressobj().decompress(r[0], 300_000))
    return None


def first(*vals):
    for v in vals:
        if v not in (None, "", [], {}):
            return v
    return None


def as_str(v) -> str | None:
    if v is None:
        return None
    if isinstance(v, list):
        v = ", ".join(as_str(x) or "" for x in v if x)
    if isinstance(v, dict):
        v = v.get("url") or v.get("@id") or v.get("name")
    v = str(v).strip() if v is not None else None
    return v or None


def phone10(v) -> str | None:
    d = re.sub(r"\D", "", str(v or ""))
    if len(d) == 11 and d.startswith("1"):
        d = d[1:]
    return d if len(d) == 10 and d[0] not in "01" else None


def year_of(v) -> int | None:
    m = re.search(r"\b(1[5-9]\d\d|20[0-2]\d)\b", str(v or ""))
    return int(m.group(1)) if m else None


def ld_image(v) -> str | None:
    if isinstance(v, list):
        v = v[0] if v else None
    if isinstance(v, dict):
        v = v.get("url") or v.get("contentUrl")
    return v if isinstance(v, str) and v.startswith("http") else None


def load_matches(db) -> dict[str, dict[str, list]]:
    m: dict[str, dict[str, list]] = defaultdict(lambda: defaultdict(list))
    for pid, src, sid, score, d in db.execute("select place_id, source, source_id, score, distance_m from matches order by score desc"):
        m[pid][src].append((sid, score, d))
    return m


MENU_HOSTS = re.compile(r"(popmenu|getbento|bentobox|toasttab|squarespace|wixstatic|wix|weebly|godaddysites|square\.site|"
                        r"spoton|clover|menufy|beyondmenu|singleplatform|cloudfront|amazonaws|googleusercontent|"
                        r"filesusr|ctfassets|shopify|webflow|imgix|dropbox|issuu|canva|menu)", re.I)


def menu_ok(url: str, web: dict | None, name: str) -> bool:
    """A linked menu counts when it is on the place's own site, a menu or site-builder host, or a
    host that carries the place's name: not a sister venue's site (Veselka linked a bar's menu)."""
    h = host_of(url)
    site = host_of((web or {}).get("final_url") or (web or {}).get("url") or "")
    if site and (h == site or h.endswith("." + site) or site.endswith("." + h)):
        return True
    if MENU_HOSTS.search(h):
        return True
    words = [w for w in fold(name).split() if len(w) >= 4]
    flat = h.replace("-", "").replace(".", "")
    return any(w in flat for w in words)


def summarize_place(db, p: dict, mt: dict[str, list], web: dict | None, commons: list, raw=None) -> dict:
    s: dict = {"place_id": p["id"], "name": p["name"], "category": p["category"], "kind": p["kind"], "tier": p["tier"]}
    src: dict[str, str] = {}

    def put(field, value, source):
        if value not in (None, "", [], {}) and field not in s:
            s[field] = value
            src[field] = source

    # ---- the raw pieces
    dohmh = sla = []
    d = db.execute("select * from od_dohmh where camis=?", (mt["dohmh"][0][0],)).fetchone() if mt.get("dohmh") else None
    if mt.get("sla"):
        sla = [db.execute("select liquor, class, description, name from od_sla where license_id=?", (sid,)).fetchone() for sid, *_ in mt["sla"]]
    dining = bool(mt.get("dining_out"))
    osm = None
    if mt.get("osm"):
        r = db.execute("select tags from osm_elements where osm_id=?", (mt["osm"][0][0],)).fetchone()
        osm = json.loads(r[0]) if r else None
    wd = None
    if mt.get("wikidata"):
        r = db.execute("select qid, label, description, inception, image, website, instagram, heritage, architect, awards, enwiki, ids, json "
                       "from wd_entities where qid=?", (mt["wikidata"][0][0],)).fetchone()
        if r:
            wd = dict(zip(["qid", "label", "description", "inception", "image", "website", "instagram", "heritage", "architect",
                           "awards", "enwiki", "ids", "json"], r))
    wp = None
    if wd and wd["enwiki"]:
        r = db.execute("select extract, url, license, thumbnail from wp_summary where title=?", (wd["enwiki"],)).fetchone()
        wp = dict(zip(["extract", "url", "license", "thumbnail"], r)) if r else None
    ex = json.loads(web["extract"]) if web and web.get("extract") else {}
    # The site's trust gate (Dec 3 card audit). Untrusted: nothing from it counts, not even its links.
    phones = [x for x in (phone10(p.get("tel")), phone10(d[6]) if d else None,
                          phone10(osm.get("phone") or osm.get("contact:phone")) if osm else None) if x]
    page_text = lambda: (db.execute("select text_snippet from web_sites where url=?", (web["url"],)).fetchone() or [""])[0] or ""
    trust = site_trust(p, web, ex, osm, phones, page_text) if web else None
    chain = bool(trust and trust["chain"])
    dropped = (trust or {}).get("drop") or {}
    shared = "hours" in dropped  # site hours may be another branch's (shared site, other city)
    if trust:
        s["website_trust"] = trust
        src["website_trust"] = "checks"
        if trust["ok"]:
            put("website", web.get("final_url") or web["url"], "web")
        else:
            ex = {}
            u = directory_site(web)
            put("website", u if u and site_named(p["name"], u) else None, "directory")
    ld = ex.get("jsonld") or {}
    sub = ex.get("subpages") or {}
    links = ex.get("links") or {}
    og = ex.get("og") or {}

    # ---- photo (licensed only) and the site's own image (unlicensed: for reference)
    for c in commons:
        put("photo", {"url": c["thumb_url"], "credit": c["credit"], "license": c["license"], "license_url": c["license_url"],
                      "file": c["file_title"], "page": c["desc_url"]}, f"commons:{c['via']}")
    # The venue's own photos (Robert, Dec 3: good, clean photos of the room and of the food and
    # drink), judged by photos.py from what the pages say, never by fetching: site_image is the
    # best room photo, else the best food (or drink) photo; photo_strip up to 5 food and drink
    # photos (a shop: products). Only a working site's own pages count. Credit the site.
    # No guessed captions (Robert, Dec 3): caption is the venue's own figcaption or None, and
    # alt is always "Photo from <host>".
    if ex and web.get("site_status") in ("ok", "empty"):
        site = web.get("final_url") or web["url"]
        ph = pick(site_pages(ex, site), p["name"], p["category"] == "shop")
        if p["category"] not in ("food", "bar", "coffee", "shop"):
            # A museum, venue or park: its room or grounds only, never its café's food.
            ph["cover"] = ph["cover"] if ph["cover"] and ph["cover"]["role"] == "room" else None
            ph["strip"] = []
        credit = host_of(site).removeprefix("www.")
        item = lambda j: {"url": j["src"], "role": j["role"], "caption": j["caption"], "caption_from": j["caption_from"],
                          "alt": f"Photo from {credit}", "page": j["page"], "credit": credit}
        if ph["cover"]:
            put("site_image", item(ph["cover"]), f"web:{ph['cover']['role']}")
        if ph["strip"]:
            put("photo_strip", [item(j) for j in ph["strip"]], "web")
        # The venue's logo (Robert, Dec 3: "logos could be cover photos"): never in the strip.
        lg = site_logos(ph["logos"], ex, web, raw)
        if lg:
            put("theme_color", site_theme_color(ex, web, raw), "web")
            put("logos", [{"url": c["src"], "role": f"logo_{k}", "kind": k, "w": c["w"], "h": c["h"], "alpha": c["alpha"],
                           "theme_color": s.get("theme_color"), "page": c["page"], "from_og": c["from_og"], "credit": credit}
                          for k, c in sorted(lg.items())], "web")
    cands = {"site_photo": (s.get("site_image"), src.get("site_image")),
             "logo_art": (next((x for x in s.get("logos", []) if x["kind"] == "art"), None), "web:logo"),
             "logo_badge": (next((x for x in s.get("logos", []) if x["kind"] == "badge"), None), "web:logo"),
             "commons": ({"url": s["photo"]["url"], "role": "commons", "caption": None, "page": s["photo"]["page"],
                          "credit": s["photo"]["credit"], "license": s["photo"]["license"]} if s.get("photo") else None,
                         src.get("photo"))}
    for k in COVER_ORDER:
        if cands[k][0]:
            put("cover", cands[k][0], cands[k][1])
            break

    # ---- blurb candidates (sources to rewrite in our own words; never shown raw)
    blurbs = []
    if wp and wp.get("extract"):
        blurbs.append({"text": wp["extract"][:1200], "source": "wikipedia", "license": wp["license"], "url": wp["url"]})
    if wd and wd.get("description"):
        blurbs.append({"text": wd["description"], "source": "wikidata", "license": "CC0"})
    for t, sname in ((as_str(ld.get("description")), "web:jsonld"), (og.get("og:description"), "web:og"),
                     ((ex.get("meta") or {}).get("description"), "web:meta")):
        if t and len(t) >= 25 and not any(b["text"] == t for b in blurbs):
            blurbs.append({"text": t[:600], "source": sname, "license": "the business's own words"})
    if osm and osm.get("description"):
        blurbs.append({"text": osm["description"][:400], "source": "osm", "license": "ODbL"})
    put("blurb", blurbs, "multi")
    # The quote the card may show: the venue's own words, from its trusted site, never a chain's.
    if trust and trust["ok"] and "quote" not in dropped:
        q = quote_of([(as_str(ld.get("description")), "web:jsonld"), (og.get("og:description"), "web:og"),
                      ((ex.get("meta") or {}).get("description"), "web:meta")], p["name"], ex.get("title") or "")
        if q:
            put("quote", {**q, "credit": host_of(web.get("final_url") or web["url"]).removeprefix("www."),
                          "url": web.get("final_url") or web["url"]}, q["source"])

    # ---- opened year (not the building's)
    since = [x["year"] for x in (ex.get("since") or []) + (sub.get("about", {}).get("since") or [])]
    wd_year = year_of(wd["inception"]) if wd else None
    put("opened_year", wd_year, "wikidata")
    put("opened_year", year_of(ld.get("foundingDate")) if not chain else None, "web:jsonld")
    if since and not chain:
        put("opened_year", Counter(since).most_common(1)[0][0] if len(set(since)) > 1 else since[0], "web:text")
    put("opened_year", year_of(osm.get("start_date")) if osm else None, "osm")
    if mt.get("lpc_building"):
        b = db.execute("select date_built, architect, hist_dist, landmark, style from od_lpc_buildings where id=?", (mt["lpc_building"][0][0],)).fetchone()
    else:
        b = None
    if b:
        put("built_year", year_of(b[0]), "lpc")

    # ---- hours: the place's own site first (fresher), then OSM
    # Only hours that validate (hours_ok); a chain's site hours are the brand's, not this branch's.
    h = parse_ld(ld) or parse_ld(sub.get("about", {}).get("jsonld")) or parse_ld(sub.get("menu", {}).get("jsonld"))
    put("hours", hours_ok(h) if not shared else None, "web:jsonld")
    put("hours", hours_ok(parse_osm(osm.get("opening_hours"))) if osm else None, "osm")
    # A bar's OSM hours beside the hours typed on its own pages, for card QA to compare (Orient
    # Express, Dec 4: OSM "Mo 07:00-15:00, 17:00-01:00", its contact page "Monday 5pm - 12am").
    # Never shown: hand-typed page hours (lunch, happy hour, am/pm slips) are too loose to stand alone.
    if src.get("hours") == "osm" and p["category"] == "bar" and trust and trust["ok"]:
        txt = "\n".join([page_text()] + [v.get("text") or "" for v in sub.values() if isinstance(v, dict)])
        th = parse_text(txt.replace("�", "-"))  # a dash the site's encoding mangled
        if th:
            s["hours_site_text"] = th

    # ---- price, cuisine
    pr = as_str(ld.get("priceRange"))
    put("price_range", pr[:20] if pr and len(pr) <= 20 else None, "web:jsonld")
    put("cuisine", as_str(ld.get("servesCuisine")), "web:jsonld")
    if osm and osm.get("cuisine"):
        put("cuisine", osm["cuisine"].replace("_", " ").replace(";", ", "), "osm")
    if d and d[7] and d[7] not in ("Other", "Not Listed/Not Applicable"):
        put("cuisine", d[7], "dohmh")

    # ---- booking, menu, ordering
    books = list(links.get("booking") or [])
    for spg in sub.values():
        books += (spg.get("links") or {}).get("booking") or []
    books.sort(key=lambda x: BOOK_ORDER.index(x["provider"]) if x["provider"] in BOOK_ORDER else 99)
    if books:
        put("booking_url", {"url": books[0]["url"], "provider": books[0]["provider"]}, "web")
    if wd:
        ids = json.loads(wd["ids"] or "{}")
        if ids.get("resy"):
            put("booking_url", {"url": None, "provider": "resy", "id": ids["resy"][0]}, "wikidata")
        elif ids.get("opentable"):
            put("booking_url", {"url": None, "provider": "opentable", "id": ids["opentable"][0]}, "wikidata")
    eats = p["category"] in ("food", "coffee", "bar", "music")  # a park's "food" page is not its menu
    menu_ld = as_str(ld.get("hasMenu")) or as_str(ld.get("menu")) if eats else None
    put("menu_url", menu_ld if menu_ld and menu_ld.startswith("http") else None, "web:jsonld")
    if eats and sub.get("menu", {}).get("url"):
        put("menu_url", sub["menu"]["url"], "web:page")
    put("menu_url", first(*[u for u in (links.get("menu_pdf") or []) + (links.get("menu") or []) if eats and menu_ok(u, web, p["name"])]), "web:link")
    orders = sorted(links.get("order") or [], key=lambda x: ORDER_ORDER.index(x["provider"]) if x["provider"] in ORDER_ORDER else 99)
    if orders:
        put("order_url", {"url": orders[0]["url"], "provider": orders[0]["provider"]}, "web")

    # ---- contact and social
    # Phone: the venue's own site or a directory, never the DOHMH filing (it can be an owner's cell).
    if "phone" not in dropped:
        put("phone", phone10(ld.get("telephone")), "web:jsonld")
        put("phone", first(*[phone10(x) for x in links.get("phones") or []]), "web")
    put("phone", phone10(p.get("tel")), "directory")
    put("phone", phone10(osm.get("phone") or osm.get("contact:phone")) if osm else None, "osm")
    put("email", first(*(links.get("emails") or [])), "web")
    social = links.get("social") or {}
    put("instagram", p.get("instagram"), "directory")
    put("instagram", social.get("instagram"), "web")
    put("instagram", wd.get("instagram") if wd else None, "wikidata")
    put("tiktok", social.get("tiktok"), "web")

    # ---- city records
    if d and d[8] in ("A", "B", "C"):
        put("health_grade", {"grade": d[8], "date": d[9]}, "dohmh")
    liq = [r[0] for r in sla if r]
    if "full_bar" in liq:
        put("liquor", "full_bar", "sla")
    elif "beer_wine" in liq:
        put("liquor", "beer_wine", "sla")
    # (No license found is not "none": matches miss, and Tavern on Jane serves late-night drinks.)
    if dining:
        put("outdoor_seating", True, "dining_out")
    if osm and osm.get("outdoor_seating") in ("yes", "no"):
        put("outdoor_seating", osm["outdoor_seating"] == "yes", "osm")

    # ---- landmark
    if mt.get("lpc_landmark"):
        r = db.execute("select name, designated, kind from od_landmarks where lp_number=?", (mt["lpc_landmark"][0][0],)).fetchone()
        put("landmark", {"type": "nyc_landmark", "name": r[0], "designated": r[1]}, "lpc")
    if mt.get("scenic"):
        r = db.execute("select name, designated from od_scenic where lp_number=?", (mt["scenic"][0][0],)).fetchone()
        put("landmark", {"type": "scenic_landmark", "name": r[0], "designated": r[1]}, "lpc")
    if b and b[3]:
        put("landmark", {"type": "nyc_landmark", "name": b[3], "built": b[0], "architect": b[1]}, "lpc")
    if wd:
        her = json.loads(wd["heritage"] or "[]")
        if her:
            put("landmark", {"type": "heritage", "name": ", ".join(her)}, "wikidata")
    if b and b[2]:
        put("landmark", {"type": "historic_district", "name": b[2], "built": b[0], "architect": b[1]}, "lpc")

    # ---- wiki ids
    if wp and wp.get("url"):
        put("wikipedia_url", wp["url"], "wikipedia")
    if wd:
        put("wikidata_id", wd["qid"], "wikidata")
        aw = json.loads(wd["awards"] or "[]")
        if aw:
            s["awards"] = aw

    # ---- website status
    if web:
        put("website_status", STATUS.get(web.get("site_status") or "", web.get("site_status")), "web")

    # ---- extras
    if osm:
        put("wheelchair", osm.get("wheelchair") if osm.get("wheelchair") in ("yes", "no", "limited") else None, "osm")
        diet = {k.split(":", 1)[1]: v for k, v in osm.items() if k.startswith("diet:") and v in ("yes", "only")}
        put("diet", diet, "osm")
    put("gift_url", first(*(links.get("gift") or [])), "web")
    put("events_url", first(*(links.get("events") or [])), "web")
    if mt.get("parks"):
        r = db.execute("select name, type, acres, acquired, waterfront from od_parks where id=?", (mt["parks"][0][0],)).fetchone()
        put("park", {"name": r[0], "type": r[1], "acres": r[2], "acquired": r[3], "waterfront": bool(r[4])}, "nyc_parks")

    # ---- closed / dead signals
    reasons = []
    if web:
        st = web.get("site_status")
        if st in ("dead", "parked"):
            reasons.append(f"website {st}")
        if st == "isp_blocked":
            reasons.append("website flagged unsafe (ISP filter)")
        if st == "redirected":
            reasons.append(f"website redirects to {web.get('final_url')}")
        # the site's own text, read with today's pattern (see run()); a site that isn't the venue's says nothing
        said = (web.get("said") or []) if trust and trust["ok"] else []
        if said:
            # Strong only within the first 4,000 characters of the home page and not an anniversary
            # ("thank you for 100 years"); deeper mentions are usually history. Dec 3 review of 54
            # sites: about half the strong ones are real closings, so this is a list for a human.
            top = [(ph, pos, ctx) for ph, pos, ctx in said if pos < 4000 and not ph.lower().startswith("thank you")]
            ph, _, ctx = (top or said)[0]
            reasons.append(("site says: " if top else "site mentions: ") + f"{ph} (“{ctx}”)")
    if wd:
        cl = json.loads(wd["json"] or "{}").get("claims", {})
        if cl.get("P576") or cl.get("P3999"):
            reasons.append("wikidata: dissolved/closed")
        elif re.match(r"(former|defunct|closed)\b", (wd.get("description") or "").lower()):
            reasons.append(f"wikidata: {wd['description'][:60]}")
    if osm and any(k.startswith(("disused:", "was:")) for k in osm):
        reasons.append("osm: disused")
    if d and d[10] and d[10] < "2024-06-01" and p["category"] in ("food", "coffee", "bar"):
        # Venues (theaters, concert halls) keep stale concession permits: only eateries count.
        reasons.append(f"dohmh: last inspected {d[10]}")
    if reasons:
        s["closed_signals"] = reasons
        # strong: the place or a curated source says so, or two independent signals agree;
        # weak: one indirect signal (a dead site or a stale inspection), worth a human look first.
        # (Wikidata's P576/P3999 alone is not enough: The Battery and the Transit Museum carry one)
        direct = any(r.startswith(("site says", "osm:")) or (r.startswith("wikidata:") and "dissolved" not in r) for r in reasons)
        s["closed_strength"] = "strong" if direct or len(reasons) >= 2 else "weak"
    # ---- Good to know: plain sentences, each from a named source
    dining_types = set()
    for sid, *_ in mt.get("dining_out") or []:
        r = db.execute("select license_type from od_dining_out where id=? and status='Issued'", (sid,)).fetchone()
        if r and r[0]:
            dining_types.add(r[0])
    lmk = {}
    if mt.get("scenic"):
        lmk["scenic"] = True
    if mt.get("lpc_landmark") or (b and b[3]):
        lmk["individual"] = True
    if b and b[2]:
        lmk["district"] = b[2]
    put("facts", good_to_know(s, src, b, dining_types, osm, lmk), "multi")
    s["sources"] = src
    s["match_ids"] = {k: v[0][0] for k, v in mt.items()}
    return s


def run(args) -> None:
    db = connect()
    with Run(db, "summarize", {"tier": args.tier, "ids": args.ids}) as run_:
        where, params = "1=1", []
        if args.tier:
            where, params = "tier=?", [args.tier]
        if args.ids:
            ids = args.ids.split(",")
            where, params = f"id in ({','.join('?' * len(ids))})", ids
        cols = ["id", "name", "category", "kind", "detail", "tier", "tel", "instagram", "website"]
        places = [dict(zip(cols, r)) for r in db.execute(f"select {', '.join(cols)} from places where {where} order by tier desc, id", params)]
        mts = load_matches(db)
        # The raw store, read-only: logo sizes and theme-color from bytes already held (no fetching).
        raw = sqlite3.connect(f"file:{RAW_DB.as_posix()}?mode=ro", uri=True, timeout=60) if RAW_DB.exists() else None
        webmap = {pid: u for pid, u in db.execute("select place_id, url from web_place")}
        # Distinct spots (about 100 m) per site host: 5 or more is a chain (Blimpie, Sonic), linked
        # but not quoted; 2 to 4 a small group (see site_trust). Directory duplicates of one place count once.
        spots = defaultdict(set)
        for u, f, la, lo in db.execute("select w.url, w.final_url, p.lat, p.lng from web_place wp join web_sites w on w.url = wp.url "
                                       "join places p on p.id = wp.place_id"):
            spots[reg_host(f or u)].add((round(la or 0, 3), round(lo or 0, 3)))
        host_n = {h: len(v) for h, v in spots.items()}
        webs = {}
        # Hosts some directory link found dead, parked or unsafe: never a fallback Website (directory_site).
        bad_hosts = {host_of(u).removeprefix("www.") for (u,) in db.execute(
            "select url from web_sites where site_status in ('dead', 'parked', 'isp_blocked')")}
        # The home page text lives in web_sites.text_snippet (not in extract): read it here for the
        # closed check, keeping only the matches, so 40k pages of text don't sit in memory.
        for row in db.execute("select url, final_url, status, site_status, extract, text_snippet from web_sites"):
            w = dict(zip(["url", "final_url", "status", "site_status", "extract"], row[:5]))
            w["host_places"] = host_n.get(reg_host(row[1] or row[0]), 0)
            w["head"] = (row[5] or "")[:2000]  # spam and other-city checks
            if NO_FETCH.search(host_of(row[0])) or NO_FETCH.search(host_of(row[1] or "")):
                # Read before the host was known to be a platform or generated directory (edan.io...):
                # none of its content counts as the venue's own.
                w.update(site_status="platform", extract=None, said=[])
            else:
                # (phrase, offset, the words around it): a closing notice tends to sit near the top;
                # history ("in 2010 X closed its doors") deeper in the about text.
                t = row[5] or ""
                w["said"] = [(m.group(0), m.start(), " ".join(t[max(0, m.start() - 80): m.end() + 60].split()))
                             for m in CLOSED_TEXT.finditer(t)][:3]
            w["bad_host"] = host_of(row[0]).removeprefix("www.") in bad_hosts
            webs[row[0]] = w
        commons: dict[str, list] = defaultdict(list)
        for row in db.execute("""select cp.place_id, cp.via, f.file_title, f.thumb_url, f.credit, f.license, f.license_url, f.desc_url
                                 from commons_place cp join commons_files f using (file_title)
                                 where f.thumb_url is not null and f.license is not null order by cp.place_id, cp.rank"""):
            commons[row[0]].append(dict(zip(["place_id", "via", "file_title", "thumb_url", "credit", "license", "license_url", "desc_url"], row)))
        prog = Progress("summarize", len(places), every=30)
        t = now_iso()
        OUT.mkdir(exist_ok=True)
        rows_csv = []
        closed = []
        db.execute("begin immediate")
        if not args.ids and not args.tier:
            db.execute("delete from place_summary")
        with io.open(OUT / "place_summary.jsonl", "w", encoding="utf-8") as jf:
            for p in places:
                if STOP.is_set():
                    break
                s = summarize_place(db, p, mts.get(p["id"], {}), webs.get(webmap.get(p["id"], "")), commons.get(p["id"], []), raw)
                db.execute("insert or replace into place_summary values (?,?,?)", (p["id"], jdump(s), t))
                jf.write(jdump(s) + "\n")
                rows_csv.append(flat(s))
                if s.get("closed_signals"):
                    closed.append({"place_id": p["id"], "name": p["name"], "tier": p["tier"], "category": p["category"],
                                   "website": p["website"], "strength": s["closed_strength"],
                                   "reasons": " | ".join(s["closed_signals"])})
                prog.tick()
        db.execute("commit")
        cols_csv = ["place_id", "name", "category", "kind", "tier"] + [c for f in FIELDS for c in (f, f + "_source")] + ["closed_signals"]
        with io.open(OUT / "place_summary.csv", "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols_csv, extrasaction="ignore")
            w.writeheader()
            w.writerows(rows_csv)
        with io.open(OUT / "closed_candidates.csv", "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=["place_id", "name", "tier", "category", "website", "strength", "reasons"])
            w.writeheader()
            w.writerows(closed)
        prog.report(final=True)
        run_.note = f"{len(rows_csv)} places, {len(closed)} closed candidates"
        log(f"[summarize] wrote out/place_summary.csv, .jsonl, out/closed_candidates.csv ({len(closed)} candidates)")


def flat(s: dict) -> dict:
    r = {k: s.get(k) for k in ("place_id", "name", "category", "kind", "tier")}
    for f in FIELDS:
        v = s.get(f)
        if isinstance(v, dict) and f in ("booking_url", "order_url"):
            v = v.get("url") or f"{v.get('provider')}:{v.get('id')}"
        elif isinstance(v, dict) and f in ("photo", "site_image", "cover"):
            v = v.get("url")
        elif isinstance(v, dict) and f == "quote":
            v = v.get("text")
        elif isinstance(v, dict) and f == "website_trust":
            v = ("ok" + (" (chain)" if v.get("chain") else "") + "".join(f"; no {k}" for k in v.get("drop") or {})
                 if v.get("ok") else "no: " + "; ".join(v.get("why") or []))
        elif isinstance(v, list) and f == "facts":
            v = " | ".join(x["text"] + (" (small print)" if x.get("small_print") else "") for x in v)
        elif isinstance(v, list) and f in ("photo_strip", "logos"):
            v = " ".join(j["url"] for j in v)
        elif isinstance(v, (dict, list)):
            v = jdump(v)
        r[f] = v
        r[f + "_source"] = s.get("sources", {}).get(f)
    r["closed_signals"] = " | ".join(s.get("closed_signals", []))
    return r


def coverage(args) -> None:
    db = connect()
    rows = [json.loads(j) for (j,) in db.execute("select json from place_summary")]
    if args.tier:
        rows = [r for r in rows if r["tier"] == args.tier]
    looked = {pid for (pid,) in db.execute("select place_id from web_place")}
    groups: dict[str, list] = {"all": rows}
    for r in rows:
        groups.setdefault(f"tier {r['tier']}", []).append(r)
        groups.setdefault(r["category"], []).append(r)
    web_rows = [r for r in rows if r["place_id"] in looked]
    if web_rows and len(web_rows) < len(rows):
        groups["web-sampled"] = web_rows
    names = list(groups)
    width = max(len(f) for f in FIELDS) + 1
    lines = ["field".ljust(width) + "".join(n[:11].rjust(12) for n in names),
             "places".ljust(width) + "".join(str(len(groups[n])).rjust(12) for n in names)]
    for f in FIELDS:
        cells = []
        for n in names:
            g = groups[n]
            if f == "website_status":
                k = sum(1 for r in g if r.get(f) == "ok")
            elif f == "website_trust":
                k = sum(1 for r in g if (r.get(f) or {}).get("ok"))
            else:
                k = sum(1 for r in g if r.get(f) not in (None, "", [], {}))
            cells.append(f"{100 * k / len(g):.1f}%".rjust(12) if g else "-".rjust(12))
        lines.append((f if f != "website_status" else "website ok").ljust(width) + "".join(cells))
    out = "\n".join(lines)
    print(out)
    with io.open(OUT / "coverage.txt", "w", encoding="utf-8") as fh:
        fh.write(out + "\n")
    log(f"[coverage] {len(rows)} places; table in out/coverage.txt")
