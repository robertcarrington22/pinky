"""Photo picking for place cards: which of a venue's own images show the room, the food and the drink.

Robert, Dec 3, 2026: cards need good, clean photos of the room and of the food and drink. A card
takes one cover (a room photo, else the best food photo, else a Commons photo, which summarize adds)
and a strip of up to 8 food and drink photos.

Everything here is judged from what the pages already told us (file name, alt text, the heading
above the image, the page it was on, sizes in the markup): no image is fetched just to judge it.
`image_size` reads the size from bytes we already have (the one cover web.py stores).

What we learned on real sites (Via Carota, Nalata Nalata):
  * og:image is often the logo. Logos, menus ("MENU", "Artboard"), screenshots, awards
    ("jamesbeard"), wordmarks and platform badges are not photos of the place.
  * Alt text is often wrong ("iced tea with lemon" on a red cocktail). Styled professional file
    names are better captions: "7_A_FriedArtichokes_v9-183.jpg" is Fried artichokes. They are also
    cleaner shots than phone snaps (IMG_1234.JPG), so they rank first.
  * PNGs are mostly flat graphics; GIF and SVG never photos.
  * Photos of people (chef, team, portraits) are never used: no personal data, and faces are
    what we avoid. A real pixel check (blur, clutter, faces) would need a decision from Robert.

Pure stdlib, no I/O: tested by photos_test.py.
"""

from __future__ import annotations

import posixpath
import re
import struct
import unicodedata
import urllib.parse

ROLES = ("room", "food", "drink", "product", "people", "other")
STRIP_MAX = 8
MIN_SIDE = 500           # px, short side, when the markup or the bytes tell us
ASPECT = (0.42, 2.4)     # width / height outside this is a banner or a strip, not a photo

# ---------------------------------------------------------------------------------------------- words

def _words(*phrases: str) -> set[str]:
    return {w for p in phrases for w in p.split()}

REJECT = {
    "logo": _words("logo logos logotype wordmark icon icons favicon sprite badge badges seal emblem monogram"),
    "menu": _words("menu menus artboard flyer poster pricelist"),
    "screenshot": _words("screenshot screenshots screencap"),
    "award": _words("award awards jamesbeard michelin zagat winner certificate accolade accolades press"),
    "platform badge": _words("yelp opentable resy tripadvisor doordash ubereats grubhub seamless instagram facebook "
                             "twitter tiktok google appstore playstore postmates"),
    "graphic": _words("arrow chevron hamburger loader loading spinner placeholder pixel spacer blank cart qr map maps "
                      "giftcard voucher signature sticker stamp illustration drawing gif pattern texture divider footer"),
}
# Inside any word of the file name too ("logoooo.png", "BlueRibbon-logo3.jpg", "YTfooter.png").
REJECT_INSIDE = {"logo": "logo", "favicon": "logo", "wordmark": "logo", "sprite": "logo", "screenshot": "screenshot",
                 "artboard": "menu", "footer": "graphic", "placeholder": "graphic"}
REJECT_PHRASES = {"screen shot": "screenshot", "james beard": "award", "gift card": "graphic", "best of": "award",
                  "as seen": "award", "coming soon": "graphic"}
PEOPLE = _words("chef chefs team staff owner owners founder founders portrait portraits headshot headshots people "
                "guest guests crowd family bartender bartenders server servers waiter waitress host hostess "
                "smiling posing selfie couple wedding bride groom profile avatar")
ROOM = _words("interior interiors room rooms space spaces shelf shelves seating seat booth booths banquette "
              "patio garden terrace rooftop courtyard counter storefront exterior facade lounge ambiance ambience "
              "inside window windows backroom barroom diningroom loft mezzanine fireplace chandelier tables")
ROOM_PHRASES = ("dining room", "bar room", "our space", "private dining", "the bar", "the room", "back room", "main room")
DRINK = _words("cocktail cocktails wine wines espresso coffee coffees latte lattes cappuccino cortado macchiato barware "
               "glassware amaro spritz negroni martini margarita margaritas beer beers cider sake tea teas matcha juice "
               "juices smoothie smoothies soda drink drinks champagne prosecco mezcal tequila whiskey whisky bourbon gin "
               "vermouth aperitivo aperitif mocktail mocktails lemonade chai boba pour bottle bottles vino natty brew")
FOOD = _words(
    "food dish dishes plate plates platter pasta pastas pizza pizzas pie salad salads soup soups stew oyster oysters "
    "clam clams scallop scallops artichoke artichokes tomato tomatoes anchovy anchovies sardine sardines chicken duck "
    "rooster beef steak steaks burger burgers sandwich sandwiches bread breads cheese cheeses dessert desserts cake "
    "cakes ice cream mousse chocolate peach peaches fish salmon tuna crudo rillette rillettes pickle pickles "
    "vegetable vegetables veggies bean beans fava pea peas potato potatoes sushi ramen noodle noodles dumpling "
    "dumplings taco tacos burrito burritos rice egg eggs brunch breakfast lunch dinner pastry pastries croissant "
    "croissants donut donuts doughnut bagel bagels tart tarts gelato granita cookie cookies risotto gnocchi lasagna "
    "spaghetti ravioli focaccia bruschetta antipasti antipasto meatball meatballs lamb pork ribs bbq shrimp prawns "
    "lobster crab octopus squid calamari mussels caviar toast avocado curry kebab falafel hummus shawarma "
    "dimsum bao pho tempura sashimi nigiri omakase wings fries hotdog sausage salami prosciutto charcuterie "
    "clementine clementines almond almonds citrus fruit fruits berries strawberry strawberries tiramisu cannoli "
    "carbonara cacio pepe ragu bolognese crostini arancini polenta branzino halibut cod oxtail brisket pastrami "
    "biscuit biscuits waffle waffles pancake pancakes omelette quiche crepe crepes dosa naan biryani tandoori "
    "kimchi bibimbap bulgogi udon soba gyoza katsu poke ceviche empanada empanadas arepa arepas tamale tamales "
    "mole guacamole nachos quesadilla churro churros flan baklava pita gyro souvlaki paella tapas chorizo "
    "lasagne cannelloni burrata mozzarella ricotta parmesan pecorino truffle truffles mushroom mushrooms greens "
    "kale beet beets carrot carrots corn squash eggplant zucchini radish fennel asparagus onion garlic herbs "
    "dough cheesecake brownie brownies macaron macarons muffin muffins scone scones sourdough loaf baguette "
    "appetizer appetizers entree entrees main mains snack snacks bite bites tasting cuisine cooked grilled fried "
    "roasted braised steamed raw cured smoked baked")
PRODUCT = _words("merch tote shirt tshirt tee hoodie hat cap candle candles apparel product products ceramic ceramics "
                 "vase lamp chair stool clock duvet")
PEOPLE_PHRASES = ("meet the", "our team", "the team")

# File-name words that say nothing about the picture.
FILLER = _words("img image images photo photos pic pics picture dsc dscn dscf pxl mvimg screen final web banner "
                "featured feature hero slide slider copy edit edited untitled scaled min large small medium grande "
                "home test new header bg background cropped crop rgb cmyk hires lowres jpeg jpg png webp mg the and of "
                "with for nyc ny new york version v1 v2 v3 resized thumb thumbnail full size item main")

STYLED = re.compile(r"^\d+(?:_\d+)*_[A-Z]{1,6}_(?P<name>[^_].*?)_v\d+-\d+$")
SNAP = re.compile(r"(^|[^a-z])(img|dsc|dscn|dscf|pxl|mvimg|photo|image)[ _+\-]?\d+|^\d{9,}\.\d+\.|^\d{8,}_[0-9a-f]{8,}_[a-z]$"
                  r"|^photo[ +_\-]?\d*$", re.I)
SIZE_SUFFIX = re.compile(r"(-\d{2,5}x\d{2,5}|-scaled|-e\d{10,}|_(?:grande|large|medium|small|compact|thumb|icon|pico|master|"
                         r"\d{2,4}x\d{0,4}|x\d{2,4}))$", re.I)
SHOPIFY_SMALL = re.compile(r"_(small|thumb|icon|compact|pico|medium|\d{2,3}x\d{0,3}|x\d{2,3})\.", re.I)
WP_SIZE = re.compile(r"-(\d{2,5})x(\d{2,5})\.(jpe?g|png|webp)$", re.I)
URL_SIZES = (re.compile(r"/(?:fill|fit|crop)/w_(\d+),h_(\d+)"),           # Wix
             re.compile(r"=w(\d+)-h(\d+)"),                                 # Google-hosted (Blogger, Sites)
             re.compile(r"[?&]w=(\d+)(?:&[^#]*?)?&h=(\d+)"),                 # imgix and friends
             re.compile(r"rs=w:(\d+),h:(\d+)"))                              # GoDaddy
HASHY = re.compile(r"^(?=.*\d)[0-9a-z]{6,}$|^[0-9a-f]{8,}$", re.I)
CAMEL = re.compile(r"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])")


def fold(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


def tokens(s: str) -> list[str]:
    s = CAMEL.sub(" ", s or "")
    s = fold(s).replace("&", " and ")
    return [w for w in re.split(r"[^a-z0-9]+", s) if w and not w.isdigit()]


def _stem(w: str) -> str:
    return w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w


def _hits(words: list[str], text: str, vocab: set[str], phrases=()) -> int:
    n = sum(1 for w in words if w in vocab or _stem(w) in vocab)
    return n + sum(2 for p in phrases if p in text)


# ---------------------------------------------------------------------------------------------- one image

def basename(url: str) -> tuple[str, str]:
    """('7_A_FriedArtichokes_v9-183', 'jpg') from a URL, %-decoded, '+' as space."""
    path = re.sub(r"/:/.*$", "", urllib.parse.urlsplit(url).path)  # GoDaddy: name.jpg/:/cr=...,rs=w:1240
    name = urllib.parse.unquote_plus(posixpath.basename(path))
    stem, dot, ext = name.rpartition(".")
    if not dot:
        stem, ext = name, ""
    q = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
    if not ext and q.get("content-type"):
        ext = q["content-type"][0].rpartition("/")[2]
    return stem, ext.lower()


def caption_of_name(stem: str) -> tuple[str | None, bool]:
    """(caption, styled). Styled professional names give a trusted caption: '7_A_FriedArtichokes_v9-183'
    -> 'Fried artichokes'. Other names give one only if two real words are left after the filler."""
    m = STYLED.match(stem)
    if m:
        words = tokens(m.group("name").replace("_", " "))
        return (_sentence(words) if words else None), True
    stem = SIZE_SUFFIX.sub("", stem)
    words = [w for w in tokens(stem.replace("_", " ")) if w not in FILLER and not HASHY.match(w) and len(w) >= 3
             and not re.match(r"^\d+[a-z]{0,2}$", w)]
    return (_sentence(words) if len(words) >= 2 else None), False


def _sentence(words: list[str]) -> str:
    s = " ".join(words)
    return s[:1].upper() + s[1:]


def size_hint(im: dict, url: str) -> tuple[int | None, int | None]:
    def num(v):
        try:
            n = int(float(str(v).strip().rstrip("px")))
            return n if n > 0 else None
        except (TypeError, ValueError):
            return None
    m = WP_SIZE.search(urllib.parse.urlsplit(url).path)
    if m:
        return int(m.group(1)), int(m.group(2))
    for rx in URL_SIZES:
        m = rx.search(url)
        if m:
            return int(m.group(1)), int(m.group(2))
    if im.get("sw"):  # the srcset candidate we took: its width is the file's
        return num(im["sw"]), None
    w, h = num(im.get("w")), num(im.get("h"))
    return (w, h) if w and h else (None, None)


def judge(im: dict, page_kind: str = "home", venue: str = "", shop: bool = False) -> dict:
    """One image -> {src, role, caption, caption_from, styled, snap, score, reject}. reject is a reason or None."""
    src = im.get("src") or ""
    stem, ext = basename(src)
    caption, styled = caption_of_name(stem)
    snap = bool(SNAP.search(stem)) and not styled
    alt = " ".join((im.get("alt") or "").split())
    near = " ".join((im.get("near") or "").split())
    if len(near.split()) > 6:  # a tagline, not a section title like "Cocktails" or "Our space"
        near = ""
    vf = fold(venue).strip()
    generic_alt = (not alt or fold(alt).strip() in {vf, "feature item", "home", "image", "photo", "picture", "untitled",
                                                    "logo", "hero", "banner", "slide", "featured image"}
                   or fold(alt) == fold(stem) or len(alt) < 3
                   or len(alt.split()) > 14)  # a sentence or a headline (news portals), not what the photo shows
    name_words = tokens(stem.replace("_", " "))
    alt_words = [] if generic_alt else tokens(alt)
    near_words = tokens(near)
    url_words = tokens(urllib.parse.urlsplit(src).path.rsplit("/", 1)[0])  # folders (/products/, /menu/...)
    name_text, alt_text = " ".join(name_words), " ".join(alt_words)
    out = {"src": src, "role": "other", "caption": None, "caption_from": None, "styled": styled, "snap": snap,
           "score": 0.0, "reject": None}

    # ---- not a photo of the place
    reason = None
    if ext in ("svg", "gif", "ico", "bmp", "tif", "tiff"):
        reason = f"{ext} graphic"
    for why, vocab in REJECT.items():
        if reason:
            break
        if any(w in vocab or _stem(w) in vocab for w in name_words + alt_words):
            reason = why
    for part, why in REJECT_INSIDE.items():
        if not reason and part in fold(stem):
            reason = why
    for p, why in REJECT_PHRASES.items():
        if not reason and (p in name_text or p in alt_text):
            reason = why
    w, h = size_hint(im, src)
    if not reason and w and min(w, h or w) < MIN_SIDE:
        reason = f"small ({w}x{h})"
    elif not reason and w and h and not ASPECT[0] <= w / h <= ASPECT[1]:
        reason = "aspect (banner or strip)"
    if not reason and SHOPIFY_SMALL.search(posixpath.basename(urllib.parse.urlsplit(src).path)):
        reason = "small (thumbnail size)"
    if reason:
        out["reject"] = reason
        return out

    # ---- what it shows: file name 2 (a styled name 6: it outvotes alt text, which is often wrong),
    # alt 2, heading above it 1, page 1
    wn = 6 if styled else 2
    score = {r: 0.0 for r in ROLES}
    for words, text, weight in ((name_words, name_text, wn), (alt_words, alt_text, 2),
                                (near_words, " ".join(near_words), 1)):
        score["people"] += weight * _hits(words, text, PEOPLE, PEOPLE_PHRASES)
        score["room"] += weight * _hits(words, text, ROOM, ROOM_PHRASES)
        score["drink"] += weight * _hits(words, text, DRINK)
        score["food"] += weight * _hits(words, text, FOOD)
        score["product"] += weight * _hits(words, text, PRODUCT)
    if "products" in url_words or ("cdn" in url_words and "shop" in url_words):
        score["product"] += 2
    # (The page an image sits on says little: about and events pages are mostly people and logos,
    # menu pages mostly scans. Only words count.)
    if score["people"]:
        out.update(role="people", reject="people (no faces)")
        return out
    # Ties: a shop's picture is its product ("Peach" is a glaze), anyone else's is food.
    first = "product" if shop else "food"
    best = max(("room", "food", "drink", "product"), key=lambda r: (score[r], r == first, r == "room"))
    if score[best] <= 0:
        best = "other"
    if ext == "png" and best not in ("food", "drink", "room"):
        out["reject"] = "png (mostly flat graphics)"
        return out
    out["role"] = best

    # ---- caption: a styled file name, else the alt text, else a descriptive file name
    if styled and caption:
        out["caption"], out["caption_from"] = caption, "filename"
    elif not generic_alt:
        out["caption"], out["caption_from"] = alt[:120], "alt"
    elif caption:
        out["caption"], out["caption_from"] = caption, "filename"

    # ---- how good: styled shots first, phone snaps last; bigger is better; PNG photos are rare
    s = min(score[best], 6) / 2 if best != "other" else 0
    s += 3 if styled else 0
    s -= 2 if snap else 0
    s -= 1 if ext == "png" else 0
    if w and h and w * h:
        s += 1 if min(w, h) >= 1000 else 0.5
    out["score"] = round(s, 2)
    return out


# ---------------------------------------------------------------------------------------------- a site

def _key(src: str) -> str:
    """Same picture, different URL (Squarespace repeats a file under a new id; size variants)."""
    stem, ext = basename(src)
    return SIZE_SUFFIX.sub("", stem).lower() + "." + ext


def pick(pages: list[tuple[str, str, list[dict]]], venue: str = "", shop: bool = False) -> dict:
    """pages: [(page_kind, page_url, images)] in page order (home first).
    -> {"photos": [every kept photo, best first], "cover": photo or None, "strip": [up to 8], "rejected": {reason: n}}.
    Cover: the best room photo, else the best food photo, else drink (a shop: product before food).
    Strip: food and drink (a shop: products), 2 slots held for good drink photos, never the cover again."""
    seen, kept, rejected = set(), [], {}
    captions = set()  # the same photo at another size or under another id, captioned the same
    order = 0
    for kind, page_url, images in pages:
        for im in images or []:
            src = im.get("src") or ""
            if not src.startswith("http"):
                continue
            k = _key(src)
            if k in seen:
                continue
            seen.add(k)
            j = judge(im, kind, venue, shop)
            order += 1
            if j["reject"]:
                r = j["reject"].split(" (")[0]
                rejected[r] = rejected.get(r, 0) + 1
                continue
            if j["role"] == "other":
                rejected["unknown subject"] = rejected.get("unknown subject", 0) + 1
                continue
            if j["caption"] and j["caption"].lower() in captions:
                continue
            if j["caption"]:
                captions.add(j["caption"].lower())
            j["page"] = page_url
            j["score"] = round(j["score"] - order * 0.01, 2)  # ties: earlier on the site first
            j["from_og"] = bool(im.get("from"))
            kept.append(j)
    kept.sort(key=lambda j: -j["score"])
    by = {r: [j for j in kept if j["role"] == r] for r in ROLES}
    order = ("room", "product", "food", "drink") if shop else ("room", "food", "drink")
    cover = next((by[r][0] for r in order if by[r]), None)
    roles = ("food", "drink") if not shop or not by["product"] else ("product", "food", "drink")
    pool = [j for j in kept if j["role"] in roles and j is not cover]
    drinks = [j for j in pool if j["role"] == "drink" and j["score"] >= 2][:2]  # not a phone snap with a guessed alt
    strip = [j for j in pool if j not in drinks][:STRIP_MAX - len(drinks)]
    strip = sorted(strip + drinks, key=lambda j: -j["score"])[:STRIP_MAX]
    slim = lambda j: {k: j[k] for k in ("src", "role", "caption", "caption_from", "styled", "page", "score")}
    return {"photos": [slim(j) for j in kept], "cover": slim(cover) if cover else None,
            "strip": [slim(j) for j in strip], "rejected": rejected}


def site_pages(ex: dict, home_url: str) -> list[tuple[str, str, list[dict]]]:
    """The (kind, url, images) list `pick` wants, from a web_sites extract."""
    pages = [("home", home_url, ex.get("images") or [])]
    for kind, sp in (ex.get("subpages") or {}).items():
        pages.append((kind, sp.get("url") or home_url, sp.get("images") or []))
    return pages


# ---------------------------------------------------------------------------------------------- bytes

def image_size(body: bytes) -> tuple[int, int] | None:
    """Width and height from a JPEG, PNG, GIF or WebP header (bytes we already hold), else None."""
    try:
        if body[:8] == b"\x89PNG\r\n\x1a\n":
            return struct.unpack(">II", body[16:24])
        if body[:6] in (b"GIF87a", b"GIF89a"):
            return struct.unpack("<HH", body[6:10])
        if body[:4] == b"RIFF" and body[8:12] == b"WEBP":
            c = body[12:16]
            if c == b"VP8 ":
                w, h = struct.unpack("<HH", body[26:30])
                return w & 0x3FFF, h & 0x3FFF
            if c == b"VP8L":
                b = body[21:25]
                return 1 + (((b[1] & 0x3F) << 8) | b[0]), 1 + (((b[3] & 0xF) << 10) | (b[2] << 2) | ((b[1] & 0xC0) >> 6))
            if c == b"VP8X":
                return 1 + int.from_bytes(body[24:27], "little"), 1 + int.from_bytes(body[27:30], "little")
        if body[:2] == b"\xff\xd8":
            i = 2
            while i + 9 < len(body):
                if body[i] != 0xFF:
                    i += 1
                    continue
                marker = body[i + 1]
                if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7 or marker == 0xFF:
                    i += 1 if marker == 0xFF else 2
                    continue
                seg = struct.unpack(">H", body[i + 2:i + 4])[0]
                if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                    h, w = struct.unpack(">HH", body[i + 5:i + 9])
                    return w, h
                i += 2 + seg
    except (struct.error, IndexError):
        return None
    return None
