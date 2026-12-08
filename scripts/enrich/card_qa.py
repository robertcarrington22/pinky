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

import display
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
# A chain's own photos shared by its branches stay (Robert, Dec 3: "chain photos of food are in
# play"): "businesses" are registered domains, so baysideny.bonchon.com and flushing.bonchon.com
# are one. (A "shared room photo" rule was tried and dropped: on Dec 3 it removed 1,468 covers,
# mostly duplicate rows of one venue and parks on nps.gov, not other branches' rooms.)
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
                      r"edit this|add your|placeholder|insert (text|description)|"
                      # a theme's pseudo-Latin filler without "lorem ipsum" (Sini Bistro: "Pretium do tenetur,
                      # tristique fusce reprehenderit…"; Dabney Lee: "Ut dignissim diam urna…")
                      r"\b(consectetur|adipiscing|eiusmod|incididunt|tenetur|reprehenderit|praesentium|pellentesque|"
                      r"vestibulum|scelerisque|dignissim|tincidunt|eleifend|feugiat|curabitur|aliquam|bibendum)\b", re.I)
# A call to action at the end, or shop-and-ship copy: an ad, not the venue's voice (Picky Barista:
# "…Join us today for the best cup of coffee and homemade pastry."; "Shop now!"; "Order today!")
AD = re.compile(r"\b(shop|order|buy|book|call|reserve|visit|join|stop by|come|try|get|contact|talk to|grab|enjoy|explore|"
                r"discover)\b[^.!?]{0,60}\b(today|now)\s*[!.]*\s*$|\b(shop|order|buy) now\b|\bjoin us today\b|"
                r"\bfree (us |u\.s\. |nationwide |standard )?shipping\b|\bvisit (one of )?our \d+\+? \w+\b|"
                r"\bwhat are you waiting for\b|\blook no further\b|\bdon'?t miss (out|it)\b", re.I)
# A critic quoted inside the venue's own words is a review (New York Neo-Futurists: "“This podcast is
# a treasure chest,” writes Jose Solís for the NY Times")
PRESS = re.compile(r"[“\"][^”\"]{3,}[,.!?]?[”\"],?\s*(writes|wrote|says|said|raves)\b", re.I)
# Starts with a word that needs the sentence before it (Electric Lady Studios: "Eventually they would
# record this abstract universal language of music in his new studio.")
DANGLING = re.compile(r"^(they|he|she|his|her|their|them|eventually|then|but|and|however|meanwhile|also|afterwards|"
                      r"thus|therefore|hence|besides|furthermore|moreover)\b", re.I)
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
TRACKING = re.compile(r"^(utm_|fbclid$|gclid$|gclsrc$|gad_|gbraid$|wbraid$|msclkid$|mc_|_ga$|igshid$|ref$|ref_src$|si$)", re.I)
TOLL_FREE = {"800", "833", "844", "855", "866", "877", "888"}
IG_HANDLE = re.compile(r"^[A-Za-z0-9._]{1,30}$")
MODERN_IN_DISTRICT = re.compile(r"(?:\b(\d{4}) building|building from (?:around )?(\d{4})).*Historic District", re.I)
IMG_OK = re.compile(r"\.(jpe?g|png|webp|avif|heic)(\?|$)", re.I)

# ---------------------------------------------------------------------------------------------- whole-site checks
# When the site itself is wrong, everything the card took from it goes, not just the line that
# showed it (Little Guyana Bake Shop's hijacked site gave it Highsnobiety's Instagram).
# Hijacked: the site's own description sells gambling, in any language (summarize's SPAM gate reads
# the title and misses "casinos", Vietnamese and Chinese spam).
HIJACK = re.compile(r"\b(online|crypto|real[- ]money|us|uk|nz|australian?|new|best|top)\s+casinos?\b|"
                    r"\bcasinos?\b.{0,80}\b(bonus(es)?|deposits?|wagering|payouts?|withdrawals?|kyc|reloads?|free spins)\b|"
                    r"\b(bonus(es)?|deposits?|wagering|payouts?)\b.{0,80}\bcasinos?\b|\bpokies\b|\bsportsbooks?\b|\bfree spins\b|"
                    r"\b(slot gacor|gacor|togel|maxwin|canlı bahis|bahis)\b|\b(mostbet|jojobet|1xbet|melbet|22bet|jerukbet|hdbet|bet365)\b|"
                    r"nhà cái|cá độ|cá cược|bắn cá|đổi thưởng|nạp rút|xổ số|tài xỉu|"
                    r"彩票|彩金|开云|体育直播|娱乐城|博彩|赛车|华体会|九游|乐鱼|优游|永利|百家乐|棋牌|网页版|登录入口|官网入口|下注|投注", re.I)
# Business directories and listing sites taken as the venue's site (Las Rosas Broadway Restaurant ->
# bizapedia.com, whose own logo became the cover; Washington Tavern -> beermenus.com's stock art).
DIRECTORY_HOST = re.compile(r"(^|\.)(bizapedia|beermenus|buzzfile|healthgrades|streeteasy)\.com$", re.I)
# A food, drink or coffee place whose site describes another trade and no food at all (Parsons
# Diner -> a dentist; The Big Apple Deli -> an insurance agency; Thai Evolution -> a martial-arts school).
OTHER_TRADE = re.compile(r"\b(dentists?|dentistry|dental|orthodont\w*|attorneys?|law firm|lawyers?|insurance|mineral rights|"
                         r"plumbing|hvac|roofing|martial arts|jiu[- ]jitsu|karate|kickboxing|chiropract\w*|real estate|realty|"
                         r"mortgages?|condominiums?|apartments for (rent|sale)|accounting|tax preparation|daycare|preschool|"
                         r"locksmith|auto repair|collision|banking|bank account|credit cards?|reit)\b", re.I)
# a church only in lower case: "Church Avenue" and "the Church of the Heavenly Rest" are addresses and
# neighbours (Am Thai Bistro, Bluestone Lane), "an inclusive Episcopal parish" is a church
CHURCH = re.compile(r"\b(church|cathedral|parish|ministry)\b")
# the place's own name says it serves food: Parsons Diner, Getty Deli, Citi Cafeteria
FOOD_NAME = re.compile(r"\b(diner|deli|gourmet|cafeteria|caf[eé]|coffee|pancakes?|pizza|bagels?|bakery|grill|kitchen|"
                       r"restaurant|bistro|bar|pub|tavern|thai|sushi|taco|burger|noodles?|eatery)\b", re.I)
FOOD_WORDS = re.compile(r"\b(restaurants?|foods?|caf[eé]s?|coffee|espresso|menus?|kitchen|dining|dine|bars?|eat|eats|eatery|"
                        r"deli|pizza|bakery|brunch|lunch|dinner|breakfast|cuisine|chefs?|drinks?|cocktails?|beers?|wines?|"
                        r"tea|catering|caterers?|grill|bistro|tacos?|sushi|burgers?|sandwich\w*|dishes|meals?)\b", re.I)


def site_problem(s: dict) -> str | None:
    """Why nothing from this place's website may be shown, else None."""
    if not s.get("website"):
        return None
    if DIRECTORY_HOST.search(host_of(s["website"]).removeprefix("www.")):
        return "a business directory, not the venue's site"
    src = s.get("sources") or {}
    texts = [(s.get("quote") or {}).get("text") or ""]
    texts += [b.get("text") or "" for b in s.get("blurb") or [] if str(b.get("source") or "").startswith("web")]
    words = " ".join(texts)
    if HIJACK.search(words):
        return "hijacked (gambling spam in its description)"
    if (s.get("category") in ("food", "bar", "coffee") and (OTHER_TRADE.search(words) or CHURCH.search(words))
            and not FOOD_WORDS.search(words)):
        # a realtor or gym filed as food (Bellmarc Realty, Drip Sweat) has the right site and the
        # wrong category: keep the site when the name has no food word and the site is named for it
        host = re.sub(r"[^a-z0-9]", "", host_of(s["website"]).lower())
        named = any(len(w) >= 4 and w in host for w in re.findall(r"[a-z0-9]+", name_ascii(s.get("name") or "")))
        if FOOD_NAME.search(s.get("name") or "") or not named:
            return "another kind of business (its description is about another trade)"
    return None


def name_ascii(n: str) -> str:
    return re.sub(r"['’]s\b", "", n.lower())


# What came from the website: summary field -> card field. A field counts only when its source is
# the web (a Commons cover, an OSM phone or a directory Instagram stays).
SITE_FIELDS = (("phone", "phone"), ("instagram", "instagram"), ("hours", "hours"), ("booking_url", "booking"),
               ("order_url", "order"), ("menu_url", "menu"), ("cover", "cover"), ("photo_strip", "photos"),
               ("quote", "quote"))


def without_site(s: dict, why: str, drop) -> dict:
    """The summary with the website and everything taken from it removed."""
    src = s.get("sources") or {}
    s = dict(s)
    drop("website", why, s.pop("website"))
    for sk, field in SITE_FIELDS:
        if s.get(sk) and (sk == "quote" or str(src.get(sk) or "").startswith("web")):
            v = s.pop(sk)
            drop(field, why, (v.get("text") or v.get("url")) if isinstance(v, dict) else (f"{len(v)} photos" if isinstance(v, list) else v))
    facts = []
    for f in s.get("facts") or []:
        if str(f.get("source") or "").startswith("web"):
            drop("good_to_know", why, f.get("text"))
        else:
            facts.append(f)
    s["facts"] = facts
    return s


# ---------------------------------------------------------------------------------------------- image file names
fname = lambda u: re.sub(r"%20|\+", " ", re.sub(r"[?#].*$", "", u or "").rsplit("/", 1)[-1]).lower()
# AI-made pictures are not photos of the place (photos.py already drops "ChatGPT-Image")
AI_IMAGE = re.compile(r"gemini[-_ ]generated|gemini[-_ ][\d.]+[-_ ]\w+[-_ ]image|code[-_ ]generated[-_ ]image|(^|[-_ ])generated[-_ ]image|dall[-_ ]?e[-_ ]?\d|"
                      r"openart[-_ ]image|midjourney|chatgpt|agent[-_ ]image|ai[-_ ]generated|stable[-_ ]diffusion|"
                      r"reference[-_ ]ima")
# A person as the subject (faces are personal data): Ioannis Coffee Chef's "me.jpg"
PERSON_IMAGE = re.compile(r"^(me|myself|us)[-_ ]?\d*\.\w+$|headshot|selfie|portrait")
# A white logo, unless it says it's for a white ground ("Logo_LIBR_tall_on-white.png")
WHITE_LOGO = re.compile(r"(?<![a-z])(white|wht|off-?white|blanco|reversed?|inverse|inverted|knockout|negative)(?![a-z])")
NOT_WHITE_LOGO = re.compile(r"on[-_ ]?white|great[-_ ]white|for[-_ ]?white|white[-_ ]?b(ack)?g(round)?|full[-_ ]?colou?r|black|colou?r")
GROUND = re.compile(r"[?&](bg|pad_color|background)=#?([0-9a-f]{6})\b", re.I)


def _light(hexcolor: str | None) -> bool | None:
    h = (hexcolor or "").lstrip("#")
    if not re.fullmatch(r"[0-9a-fA-F]{6}", h):
        return None
    r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6


# A site's promo graphics: text on a picture ("Holiday-Cards-2-Banner-1800x800.jpg" at Clic, Dec 4).
# Not "header" or "slider" (often the site's best room or plate photo), nor "ad"/"sale" (hash
# fragments and product names); audited Dec 4 on 134k cards: about 750 photos.
BANNER = re.compile(r"(?<![a-z])(banners?|promos?|flyers?|posters?)(?![a-z])")
# Another company's logo used as the venue's (an App Store badge, a press logo, the POS maker's):
# audited Dec 4, ~200 covers. Not "clover" (Clover Hospitality is a restaurant group), "square",
# "slice" or "toast" alone (logo-square.jpg, newyorker-slice.jpg).
THIRD_PARTY_LOGO = re.compile(
    r"(?<![a-z])(b-?corp|app-?store|google-?play|play-?store|uber-?eats|door-?dash|grub-?hub|seamless|postmates|"
    r"yelp|trip-?advisor|open-?table|zagat|michelin|eater|infatuation|time-?out|new-?york-?times|nyt|new-?yorker|"
    r"bon-?app[eé]tit|allure|vogue|forbes|miami-?herald|food-?network|white-?claw|visa|mastercard|paypal|venmo|"
    r"klarna|afterpay|toast-?logo|bbb|better-?business|wedding-?wire|the-?knot|houzz)s?(?![a-z])")


def picture_problem(j: dict, name: str, site: str = "") -> str | None:
    """What the file name says the picture is, when it isn't the place."""
    f = fname(j.get("url"))
    words = re.sub(r"[_+\s]", "-", f)
    role = str(j.get("role") or "")
    if AI_IMAGE.search(f):
        return "an AI-generated picture (file name)"
    if PERSON_IMAGE.search(f) and not any(w in name.lower() for w in ("portrait", "headshot", "selfie")):
        return "a picture of a person (file name)"
    if role != "commons" and not role.startswith("logo") and BANNER.search(words):
        return "a banner or promo graphic (file name)"
    m = THIRD_PARTY_LOGO.search(words) if role.startswith("logo") else None
    if m:
        brand = m.group(1).replace("-", "")
        if brand not in re.sub(r"[^a-z]", "", (name + site).lower()):
            return "another company's logo (file name)"
    return None


SHOPIFY_WIDTH = re.compile(r"\{width\}|%7Bwidth%7D", re.I)


def fill_width(u: str | None) -> str | None:
    """Shopify image addresses copied from a page's script before it fills in the size
    ("..._{width}x.jpg", By Mara, Dec 4): the size the page would ask for. Any other host's
    template stays as it is and fails image_problem."""
    if u and SHOPIFY_WIDTH.search(u) and ("/cdn/shop/" in u or "cdn.shopify.com" in u):
        return SHOPIFY_WIDTH.sub("1200", u)
    return u


def white_logo_on_light(j: dict) -> bool:
    """A white logo shown on a pale ground disappears (Tops Diner: getbento's logo-white.png padded
    with bg=EDEDF1). The ground is the image's own padding colour when the URL sets one; a badge
    without one is drawn on a tint of the theme colour, pale unless that colour is dark. A full-bleed
    logo JPG with no ground in its URL has its own background, so it stays."""
    if not str(j.get("role") or "").startswith("logo"):
        return False
    f = fname(j.get("url"))
    if not WHITE_LOGO.search(f) or NOT_WHITE_LOGO.search(f):
        return False
    g = GROUND.search(j.get("url") or "")
    if g:
        return bool(_light(g.group(2)))
    return j.get("kind") == "badge" and _light(j.get("theme_color")) is not False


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


def _opens(day: list) -> int | None:
    return int(day[0][0][:2]) * 60 + int(day[0][0][3:]) if day else None


def early_bar_problem(s: dict) -> str | None:
    """A bar whose OSM hours open in the morning while its own pages say 4+ hours later, on 2+ days:
    a café's or a former tenant's hours (Orient Express, Dec 4: OSM 7 AM, its site 5 PM). A bar
    that really opens early (Irish Haven, Bar Pisellino at 8) has no page saying otherwise."""
    t = s.get("hours_site_text") or {}
    h = s.get("hours") or {}
    if (s.get("sources") or {}).get("hours") != "osm" or not t:
        return None
    days = [d for d in DAYS if _opens(h.get(d)) is not None and _opens(t.get(d)) is not None
            and _opens(h[d]) < 11 * 60 and _opens(t[d]) - _opens(h[d]) >= 4 * 60]
    return "a bar's morning opening its own site doesn't list" if len(days) >= 2 else None


DELIVERY_STORE = re.compile(r"(doordash\.com/store/|ubereats\.com/.*store/|grubhub\.com/restaurant/|seamless\.com/menu/|"
                            r"postmates\.com/store/|trycaviar\.com/)", re.I)
MENU_IMAGE = re.compile(r"\.(jpe?g|png|webp|gif|avif|heic)$", re.I)
CATERING = re.compile(r"cater", re.I)


def image_problem(u: str | None) -> str | None:
    if not u:
        return "no url"
    if not u.startswith("https://"):
        return "not https (iOS won't load it)"
    if re.search(r"\.svg(\?|$)", u, re.I):
        return "SVG (the app's image view can't draw it)"
    if re.search(r"[{}]|%7b|%7d", u, re.I):
        return "an unfilled template address (won't load)"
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
    """Stock or template: the same image on 3+ different businesses' sites."""
    if j.get("role") == "commons":
        return None
    if ctx["image_hosts"].get(img_key(j.get("url") or ""), 0) >= SHARED_IMAGE:
        return f"same image on {SHARED_IMAGE}+ businesses' sites (stock or template)"
    return None


# ---------------------------------------------------------------------------------------------- one site, several locations
# Robert (Dec 8): when several places share one website (one registered domain), what belongs to one
# location shows only there. Russ & Daughters at the Brooklyn Navy Yard had the 179 E Houston St
# storefront photo, the Houston St phone and the Toast order link. Location facts (a storefront or
# room cover, a Commons photo cover, hours, phone, booking and order links) stay only on the place whose
# address the page (or the photo's file name) names; when the pages can't tell, no location keeps them.
# The brand's things stay on every location: a logo cover, food photos, About, Good to know, the menu,
# Instagram, the Website link. A domain with one location is not a chain.
DIRECTION = {"e", "w", "n", "s", "east", "west", "north", "south"}


def loc_key(address: str | None) -> tuple | None:
    """'502 W 34th St' -> ('502', '34'); '141 Flushing Ave' -> ('141', 'flushing'); no number -> None."""
    t = fold(address).split()
    if not t or not t[0][0].isdigit():
        return None
    num = [t.pop(0)]
    while t and t[0].isdigit():  # Queens: '35-01 36th St' folds to '35 01 36th st'
        num.append(t.pop(0))
    while t and t[0] in DIRECTION:
        t.pop(0)
    if not t:
        return None
    return (" ".join(num), ORDINAL.get(t[0], re.sub(r"^(\d+)(st|nd|rd|th)$", r"\1", t[0])))


ORDINAL = {w: str(i) for i, w in enumerate("first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth".split(), 1)}
SAME_SPOT_M = 200  # a listing without a street number belongs to the location this close (the Met's café, 1000 5th Ave)


def loc_pattern(key: tuple) -> re.Pattern:
    """'179 E. Houston St' gives ('179', 'houston'); '1000 Fifth Avenue' gives ('1000', '5')."""
    street = re.escape(key[1]) + "(?:st|nd|rd|th)?"
    word = next((w for w, n in ORDINAL.items() if n == key[1]), None)
    if word:
        street = f"(?:{street}|{word})"
    return re.compile(rf"\b{re.escape(key[0])} (?:(?:e|w|n|s|east|west|north|south) )?{street}\b")


def names_loc(text: str, key: tuple) -> bool:
    """Does the (folded) text give this street address?"""
    return bool(key and text and loc_pattern(key).search(text))


def locations(ss: list[dict], places: dict) -> dict[str, int]:
    """{place_id: location number}: one street address is one location (two listings of one shop count
    once); a listing without a street number joins the location within SAME_SPOT_M, or makes its own."""
    def metres(a, b):
        return ((a[0] - b[0]) * 111_000) ** 2 + ((a[1] - b[1]) * 84_000) ** 2 <= SAME_SPOT_M ** 2
    out, by_key, spots = {}, {}, []  # spots: (location, (lat, lng))
    keyed = [(s["place_id"], loc_key((places.get(s["place_id"]) or {}).get("address"))) for s in ss]
    for pid, k in sorted(keyed, key=lambda x: x[1] is None):
        p = places.get(pid) or {}
        ll = (p["lat"], p["lng"]) if p.get("lat") is not None and p.get("lng") is not None else None
        if k is not None:
            out[pid] = by_key.setdefault(k, len(by_key))
        else:
            out[pid] = next((loc for loc, x in spots if ll and metres(ll, x)), None)
            if out[pid] is None:
                out[pid] = len(by_key) + len(spots) + 1000
        if ll:
            spots.append((out[pid], ll))
    return out


def has_phone(text: str, phone: str) -> bool:
    d = re.sub(r"\D", "", phone or "")[-10:]
    return len(d) == 10 and bool(re.search(rf"(?<!\d)(?:1 )?{d[:3]} ?{d[3:6]} ?{d[6:]}(?!\d)", text or ""))


def page_key(url: str | None) -> str:
    """One page, however it was written: no scheme, www, fragment or trailing slash."""
    p = urlsplit(url or "")
    return (p.hostname or "").removeprefix("www.") + (p.path.rstrip("/") or "") + (f"?{p.query}" if p.query else "")


def page_texts(sites) -> dict[str, str]:
    """{page_key: folded text} for every page a site's read gave us (home page with its JSON-LD address,
    and its subpages). sites: (url, final_url, text_snippet, extract json)."""
    out: dict[str, list] = defaultdict(list)

    def street(o, acc):
        if isinstance(o, dict):
            for k, v in o.items():
                if k in ("streetAddress", "telephone") and isinstance(v, str):
                    acc.append(v)
                else:
                    street(v, acc)
        elif isinstance(o, list):
            for v in o:
                street(v, acc)
        return acc

    for url, final, text, ex in sites:
        e = json.loads(ex) if isinstance(ex, str) else (ex or {})
        home = " ".join([text or "", " ".join(street(e.get("jsonld_all") or e.get("jsonld") or {}, [])),
                         " ".join((e.get("links") or {}).get("phones") or [])])
        for u in {url, final} - {None}:
            out[page_key(u)].append(home)
        for sp in (e.get("subpages") or {}).values():
            if isinstance(sp, dict) and sp.get("url") and sp.get("text"):
                out[page_key(sp["url"])].append(sp["text"])
    return {k: fold(" ".join(dict.fromkeys(v))) for k, v in out.items()}


def is_root(url: str | None) -> bool:
    p = urlsplit(url or "")
    return p.path.strip("/") in ("", "index.html", "index.php", "home") and not p.query


def chain_locations(rows: list[dict], places: dict, pages: dict[str, str]) -> dict:
    """{place_id: {"drop": {field: why}, "cover": the brand's cover or None}} for places on a shared
    website whose location facts belong to another location (or to no location we can tell).
    places: {place_id: {"address", "lat", "lng"}}; pages: page_texts()."""
    groups = defaultdict(list)
    for s in rows:
        if s.get("website"):
            groups[reg_host(s["website"])].append(s)
    by_dom = defaultdict(dict)
    for k, t in pages.items():
        by_dom[reg_host("http://" + k)][k] = t
    out = {}
    for dom, ss in groups.items():
        if len(ss) < 2:
            continue
        where = locations(ss, places)
        if len(set(where.values())) < 2:
            continue  # one location: not a chain
        pats = defaultdict(list)  # location -> its street addresses' patterns
        for s in ss:
            k = loc_key((places.get(s["place_id"]) or {}).get("address"))
            if k and k not in [x[0] for x in pats[where[s["place_id"]]]]:
                pats[where[s["place_id"]]].append((k, loc_pattern(k)))
        seen: dict[str, set] = {}

        def named(text: str) -> set:
            if text not in seen:
                seen[text] = {loc for loc, ps in pats.items() if text and any(p.search(text) for _, p in ps)}
            return seen[text]
        group_pages = by_dom.get(dom, {})
        phone_at: dict[str, object] = {}

        def owns(s) -> bool:
            """Is the place's own page about its location? It names only this address; or it's a
            location page (not the home page) that names this address, or names none and no other
            location points at it."""
            u, me = s["website"], where[s["place_id"]]
            n = named(pages.get(page_key(u), ""))
            if n == {me}:
                return True
            if is_root(u) or n - {me} and me not in n:
                return False
            if me in n:
                return True
            return not n and all(where[o["place_id"]] == me for o in ss if page_key(o["website"]) == page_key(u))

        def phone_loc(ph: str):
            """The one location whose pages give this phone, or None."""
            if ph not in phone_at:
                locs = {next(iter(n)) for t in group_pages.values() if has_phone(t, ph) for n in [named(t)] if len(n) == 1}
                phone_at[ph] = next(iter(locs)) if len(locs) == 1 else None
            return phone_at[ph]

        phones = defaultdict(set)
        for s in ss:
            if s.get("phone"):
                phones[re.sub(r"\D", "", s["phone"])[-10:]].add(where[s["place_id"]])
        commons = defaultdict(set)  # a Wikidata (P18) photo -> the locations it's on
        for s in ss:
            for u in {(s.get("photo") or {}).get("url"), (s.get("cover") or {}).get("url")
                      if (s.get("sources") or {}).get("cover") == "commons:p18" else None} - {None}:
                commons[u].add(where[s["place_id"]])
        for s in ss:
            src, me, drop = s.get("sources") or {}, where[s["place_id"]], {}
            mine = owns(s)
            ph = s.get("phone")
            if ph and len(phones[re.sub(r"\D", "", ph)[-10:]]) > 1:
                at = phone_loc(ph)
                if at != me:
                    drop["phone"] = ("another location's number (one site, several locations)" if at is not None else
                                     "one number on several locations of one site; its pages don't say whose")
            elif ph and str(src.get("phone") or "").startswith("web") and not mine:
                drop["phone"] = "from a page that isn't this location's"
            if s.get("hours") and str(src.get("hours") or "").startswith("web") and not mine:
                drop["hours"] = "from a page that isn't this location's"
            for f, field in (("booking_url", "booking"), ("order_url", "order")):
                if s.get(f) and src.get(f) == "web" and not mine:
                    drop[field] = "from a page that isn't this location's"
            c, role = s.get("cover") or {}, str(src.get("cover") or "")
            if role == "web:room":
                shot = named(fold(fname(c.get("url"))) + " " + fold(c.get("caption") or ""))
                if shot:
                    keep = shot == {me}  # 'facade 179 E Houston St ... storefront.jpg'
                elif page_key(c.get("page")) == page_key(s["website"]):
                    keep = mine
                else:
                    n = named(pages.get(page_key(c.get("page")), ""))
                    keep = n == {me} or (mine and not is_root(c.get("page")) and n <= {me} and
                                         page_key(c.get("page")).startswith(page_key(s["website"])))
                if not keep:
                    drop["cover"] = "a photo of another location (or one the pages don't place)"
            elif role == "commons:p18" and len(commons[c.get("url")]) > 1:
                drop["cover"] = "the brand's Wikidata photo, on several locations"
            if drop:
                new = None
                if "cover" in drop:  # the brand's cover instead, in summarize's order (COVER_ORDER)
                    lg = s.get("logos") or []
                    photo = s.get("photo")
                    psrc = str(src.get("photo") or "")
                    ok_photo = photo and (psrc == "commons:geo" or psrc == "commons:p18" and len(commons[photo.get("url")]) <= 1)
                    new = (next((x for x in lg if x.get("kind") == "art"), None)
                           or ({"url": photo["url"], "role": "commons", "caption": None, "page": photo.get("page"),
                                "credit": photo.get("credit"), "license": photo.get("license")} if ok_photo else None)
                           or next((x for x in lg if x.get("kind") == "badge"), None))
                    if new and new.get("url") == c.get("url"):
                        new = None
                out[s["place_id"]] = {"drop": drop, "cover": new, "domain": dom}
    return out


def chain_stats(rows: list[dict], places: dict) -> tuple[int, int]:
    """(domains on 2+ places, domains on 2+ different locations)."""
    groups = defaultdict(list)
    for s in rows:
        if s.get("website"):
            groups[reg_host(s["website"])].append(s)
    multi = [ss for ss in groups.values() if len(ss) > 1]
    return len(multi), sum(len(set(locations(ss, places).values())) > 1 for ss in multi)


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

    # ---- a website that isn't this venue's: nothing from it stays
    why = site_problem(s)
    if why:
        s = without_site(s, why, drop)
        src = s.get("sources") or {}

    # ---- one site, several locations: another location's photo, phone, hours and links go
    loc = (ctx.get("locations") or {}).get(s["place_id"])
    elsewhere = set()  # another location's booking and order links, never shown as the menu instead
    if loc:
        s = dict(s)
        for field, why in loc["drop"].items():
            v = s.pop({"booking": "booking_url", "order": "order_url"}.get(field, field), None)
            if isinstance(v, dict) and v.get("url") and field in ("booking", "order"):
                elsewhere.add(clean_url(v["url"]))
            if v:
                drop(field, why, (v.get("url") if isinstance(v, dict) and v.get("url") else json.dumps(v)[:120]
                                  if isinstance(v, dict) else v))
        if "cover" in loc["drop"] and loc.get("cover"):
            s["cover"] = loc["cover"]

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
        why = hours_problem(s["hours"], src.get("hours")) or (early_bar_problem(s) if cat == "bar" else None)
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
        if not (o.get("url") and clean_url(o["url"])):
            drop("order", "no link", o)
        elif display.RESERVATION_PATH.search(urlsplit(o["url"]).path + "/"):
            drop("order", "a reservations page, not ordering", o["url"])
        elif DELIVERY_STORE.search(o["url"]) and ctx.get("order_spots", {}).get(o["url"], 0) >= 2:
            # one store page on a chain's site, shown at every branch (Burger Village, Dec 4:
            # the Hicksville DoorDash store on the Tribeca card)
            drop("order", "one delivery store's page on places at different spots", o["url"])
        else:
            links["order"] = {"url": clean_url(o["url"]), "provider": o.get("provider")}
    # the menu: one best link for the row (dinner, then a menu page, then a PDF), the rest kept as menu.urls
    menus = []
    for m in re.split(r",\s*(?=https?://)", str(s.get("menu_url") or "")):
        m = m.strip()
        if not m:
            continue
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
        elif mu in elsewhere:
            drop("menu", "another location's order or booking link", mu)
        elif MENU_IMAGE.search(urlsplit(mu).path):
            drop("menu", "a single image, not a menu", mu)  # Lion Dance: one drink photo
        elif mu not in menus:
            menus.append(mu)
    if menus and all(CATERING.search(urlsplit(m).path) for m in menus):
        # the catering menu alone isn't the menu you order from at the table (Burger Village, Dec 4)
        for m in menus:
            drop("menu", "a catering menu only", m)
        menus = []
    if menus:
        links["menu"] = sorted(menus, key=display.menu_rank)[0]
    seen = set()
    for k in ("booking", "order", "menu"):
        u = links.get(k) if isinstance(links.get(k), str) else (links.get(k) or {}).get("url")
        if u and u in seen:
            drop(k, "same link as another row", u)
            links.pop(k)
        elif u:
            seen.add(u)
    for k in ("booking", "order"):
        if links.get(k):
            links[k]["provider_name"] = display.provider_name(links[k].get("provider"), links[k]["url"])
    if links.get("menu"):  # flat, as the app's PlaceSummary reads it (lib/placeCard.ts)
        mu = links.pop("menu")
        links["menu_url"], links["menu_host"] = mu, display.site_name(mu)
        if len(menus) > 1:
            links["menu_urls"] = sorted(menus, key=display.menu_rank)
    card.update(links)

    # ---- cover and photos
    site_host = host_of(s.get("website") or "")
    cover = s.get("cover")
    if cover:
        cover = dict(cover, url=fill_width(cover.get("url")))
        why = image_problem(cover.get("url")) or picture_problem(cover, name, site_host) or shared_image(cover, ctx)
        if not why and white_logo_on_light(cover):
            why = "a white logo on a light ground (invisible)"
        if why:
            drop("cover", why, cover.get("url"))
        else:
            c = {k: cover.get(k) for k in ("url", "role", "credit", "license", "page", "theme_color") if cover.get(k)}
            role = c.get("role") or ""
            # kind: what the app draws (full-bleed photo, logo art, or a centred badge); credit bare
            # ("viacarota.com", "Arnold Gatilao, CC BY 2.0"): the app adds "Photo:" or "Logo:"
            c["kind"] = role if role in ("logo_art", "logo_badge") else "photo"
            if role == "commons":
                # "Jim.henderson / Wikimedia Commons, CC BY-SA 3.0" -> "Jim.henderson, CC BY-SA 3.0"
                who = re.sub(r"\s*/\s*Wikimedia Commons\b", "", c.get("credit") or "").strip(" ,")
                lic = c.get("license")
                c["credit"] = ", ".join(x for x in (who or "Wikimedia Commons", lic if lic and lic not in who else None) if x)
            else:
                c["credit"] = display.site_name(c.get("page") or cover.get("url")) if not c.get("credit") else c["credit"]
            card["cover"] = c
    strip, keys = [], {img_key(card["cover"]["url"])} if card.get("cover") else set()
    for j in s.get("photo_strip") or []:
        j = dict(j, url=fill_width(j.get("url")))
        why = image_problem(j.get("url"))
        k = img_key(j.get("url") or "")
        if not why and k in keys:
            why = "same photo as the cover or another in the strip"
        why = why or picture_problem(j, name, site_host) or shared_image(j, ctx)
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
        calm = display.calm_quote(t)  # no exclamation marks: cut before the first one, or nothing
        why = None if calm else "every sentence ends in an exclamation mark"
        t = calm or t
        why = why or text_problem(t, name)
        if not why and len(t) > QUOTE_MAX:
            why = f"longer than {QUOTE_MAX} characters"
        if not why and len(t.split()) < QUOTE_MIN_WORDS:
            why = "too short to say anything"
        if not why and CONTACT.search(t):
            why = "a link, handle or phone number in the words"
        if not why and SEO.search(t):
            why = "advertising or review language"
        if not why and AD.search(t):
            why = "an advertising call to action"
        if not why and PRESS.search(t):
            why = "a critic's quote (a review)"
        if not why and DANGLING.search(t):
            why = "starts with a word that needs the sentence before it"
        if not why and low_info(t, name, cat):
            why = "says only the name, kind and city"
        if not why and ctx["text_hosts"].get(fold(t), 0) >= SHARED_TEXT:
            why = f"same words on {SHARED_TEXT}+ sites"
        if why:
            drop("quote", why, t[:120])
        else:
            qu = clean_url(q.get("url")) or card.get("website")
            card["quote"] = {"text": t, "credit": q.get("credit"), "url": qu,
                             "host": display.site_name(qu)}  # "Read more on <host>"

    # ---- Good to know and the small print
    gtk, texts = [], set()
    small = {}
    for f in s.get("facts") or []:
        t = tidy(f.get("text"))
        if f.get("small_print"):
            if f.get("source") == "dohmh":
                small["health"] = {"grade": f.get("grade"), "month": f.get("month"), "credit": f.get("credit")}
            continue
        if f.get("source") == "lpc":
            t = display.landmark_text(t)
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
    gtk.sort(key=display.gtk_rank)  # drinks, outdoor tables, the year, the building, price, the rest
    # (the app draws the phone as Good to know's last row from card.phone; it only needs a credit here)
    if gtk:
        card["good_to_know"] = gtk

    # ---- the small print: the health grade, then what each shown source vouches for
    site = display.site_name(card.get("website"))
    names = {"web": site, "wikidata": "Wikidata", "osm": "OpenStreetMap", **CITY["source_names"]}
    small_print = []
    h = small.get("health")
    if h and h.get("grade") and display.month_text(h.get("month")):
        small_print.append({"label": f"Health inspection: {h['grade']}, {display.month_text(h['month'])}",
                            "source": CITY["source_names"]["dohmh"]})
    by_source: dict[str, list] = {}
    credits = [(f["source"], display.fact_label(f)) for f in gtk]
    if card.get("phone") and str(src.get("phone") or "").startswith("web"):
        credits.append((src["phone"], "phone"))  # the directory's phone needs no credit line
    for source, label in credits:
        who = names.get((source or "").split(":")[0])
        if who and label not in by_source.setdefault(who, []):
            by_source[who].append(label)
    if card.get("hours"):
        who = site if (src.get("hours") or "").startswith("web") else "OpenStreetMap"
        if who and "hours" not in by_source.setdefault(who, []):
            by_source[who].append("hours")
    for who, labels in by_source.items():
        if labels:
            small_print.append({"label": " and ".join([", ".join(labels[:-1]), labels[-1]] if len(labels) > 1 else labels),
                                "source": who})
    card["small_print"] = small_print
    if h:
        card["health"] = h  # the grade itself, for the app's own use

    # ---- the header: "Italian · West Village", and the week's pattern under today's hours
    where = (ctx.get("where") or {}).get(s["place_id"]) or (None, None)
    line = display.kind_line(s, display.neighborhood(*where))
    if line:
        card["kind_line"] = line
    if card.get("hours"):
        pat = display.hours_pattern(card["hours"])
        if pat:
            card["hours_pattern"] = pat

    # ---- how full the card is (for the report, not shown)
    rich = sum(bool(card.get(k)) for k in ("cover", "quote", "photos", "hours", "good_to_know"))
    card["fullness"] = "rich" if rich >= 3 else "basic" if rich >= 1 or card.get("website") else "bare"
    if s.get("closed_strength") == "strong":
        card["closed_flag"] = s.get("closed_signals")
    card["dropped"] = dropped
    return card


def shared_counts(rows: list[dict]) -> dict:
    """How many different businesses (registered domains) share each image, quote and phone."""
    img, txt, ph = defaultdict(set), defaultdict(set), defaultdict(set)
    for s in rows:
        # A site read and trusted names the business; the directory's link to a site we couldn't read
        # (summarize.directory_site, Dec 8) is only a link, so those places count one by one, as before.
        own = s.get("website") if (s.get("sources") or {}).get("website") != "directory" else None
        site = reg_host(own or "") or s["place_id"]
        for j in [s.get("cover")] + list(s.get("photo_strip") or []):
            if j and j.get("url") and j.get("role") != "commons":
                img[img_key(fill_width(j["url"]))].add(site)
        if s.get("quote"):
            txt[fold(tidy(s["quote"]["text"]))].add(site)
        if s.get("phone"):
            ph[s["phone"]].add(site)
    return {"image_hosts": {k: len(v) for k, v in img.items() if len(v) > 1},
            "text_hosts": {k: len(v) for k, v in txt.items() if len(v) > 1},
            "phone_spots": {k: len(v) for k, v in ph.items() if len(v) > 1}}


def order_spots(rows: list[dict], where: dict) -> dict:
    """How many different spots (about 100 m apart) carry each delivery store's page: two directory
    rows for one shop count once."""
    spots = defaultdict(set)
    for s in rows:
        u = (s.get("order_url") or {}).get("url")
        if u and DELIVERY_STORE.search(u):
            la, lo = where.get(s["place_id"]) or (None, None)
            spots[u].add((round(la, 3), round(lo, 3)) if la is not None and lo is not None else s["place_id"])
    return {u: len(v) for u, v in spots.items() if len(v) > 1}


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
        ctx["where"] = {pid: (lat, lng) for pid, lat, lng in db.execute("select id, lat, lng from places")}
        ctx["order_spots"] = order_spots(rows, ctx["where"])
        places = {pid: {"address": a, "lat": la, "lng": lo} for pid, a, la, lo in db.execute("select id, address, lat, lng from places")}
        doms = {d for d, n in Counter(reg_host(r["website"]) for r in rows if r.get("website")).items() if n > 1}
        pages = page_texts((u, f, t, e) for u, f, t, e in db.execute("select url, final_url, text_snippet, extract from web_sites")
                           if reg_host(f or u) in doms)
        ctx["locations"] = chain_locations(rows, places, pages)
        n_shared, n_chains = chain_stats(rows, places)
        log(f"[qa] {n_shared} websites on 2+ places, {n_chains} on 2+ locations; "
            f"{len(ctx['locations'])} places lose another location's facts")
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
                 ("booking", "booking_url"), ("menu_url", "menu_url"), ("order", "order_url"), ("cover", "cover"),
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
