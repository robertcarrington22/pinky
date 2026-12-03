"""Photo picking for place cards: which of a venue's own images show the room, the food and the drink.

Robert, Dec 3, 2026: cards need good, clean photos of the room and of the food and drink. A card
takes one cover (a room photo, else the best food photo, else a Commons photo, which summarize adds)
and a strip of up to 5 food and drink photos.

Robert, Dec 3, on the first pass ("think about photos, bar materials is bad algo. dont guess at
picture descriptions"):
  * No guessed captions. A caption is kept only when the venue labels that exact photo on the page
    (a <figcaption> or a caption block in the same <figure>); the app shows "Photo from <host>".
    The file name and alt text still decide the role, never the words shown.
  * For restaurants, bars and cafes the strip is plated food, drinks or the room. Ingredients,
    prep, tools and materials (barware, shucking, raw fish on ice, a cheese glossary, tins) are
    out, and so is food whose words don't name a dish or a cooking method ("Tomatoes",
    "Anchovies", "Pickles"). Phone snaps are never food or drink. If the words can't tell, the
    photo is left out: 3 to 5 good photos beat 8 mixed ones. Shops are different (their products).
  * Names still lie: "ChocolateMousse" can be a mixing bowl. Only a pixel check can tell a plated
    dish from prep; that needs Robert's yes (HANDOFF.md).

Everything here is judged from what the pages already told us (file name, alt text, the heading
above the image, the page it was on, sizes in the markup): no image is fetched just to judge it.
`image_size` reads the size from bytes we already have (the one cover web.py stores).

What we learned on real sites (Via Carota, Nalata Nalata):
  * og:image is often the logo. Logos, menus ("MENU", "Artboard"), screenshots, awards
    ("jamesbeard"), wordmarks and platform badges are not photos of the place.
  * Alt text is often wrong ("iced tea with lemon" on a red cocktail). Styled professional file
    names say more: "7_A_FriedArtichokes_v9-183.jpg" is fried artichokes. They are also cleaner
    shots than phone snaps (IMG_1234.JPG), so they rank first.
  * PNGs are mostly flat graphics; GIF and SVG never photos.
  * The venue's own logo is never a photo, but Robert (Dec 3) wants it as a cover fallback: kept
    as role "logo", kind "art" (a full-width graphic, JPG/WebP, no transparency: shown full-bleed)
    or "badge" (small or transparent, PNG/SVG: centered on a tint of the site's theme color).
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

ROLES = ("room", "food", "drink", "product", "people", "logo", "other")
STRIP_MAX = 5           # never padded: fewer good photos beat more mixed ones
MIN_SIDE = 500           # px, short side, when the markup or the bytes tell us
ASPECT = (0.42, 2.4)     # width / height outside this is a banner or a strip, not a photo

# ---------------------------------------------------------------------------------------------- words

def _words(*phrases: str) -> set[str]:
    return {w for p in phrases for w in p.split()}

LOGO = _words("logo logos logotype wordmark monogram emblem")
REJECT = {
    "icon": _words("icon icons favicon sprite badge badges seal"),
    "menu": _words("menu menus artboard flyer poster pricelist"),
    "screenshot": _words("screenshot screenshots screencap"),
    "award": _words("award awards jamesbeard michelin zagat winner certificate accolade accolades press"),
    "platform badge": _words("yelp opentable resy tripadvisor doordash ubereats grubhub seamless instagram facebook "
                             "twitter tiktok google appstore playstore postmates"),
    "graphic": _words("arrow chevron hamburger loader loading spinner placeholder pixel spacer blank cart qr map maps "
                      "giftcard voucher signature sticker stamp illustration drawing gif pattern texture divider footer"),
    "ai image": _words("chatgpt gpt midjourney dalle aigenerated"),
}
# Photos hosted by a platform (an Instagram feed widget, Google Maps place photos): never ours to
# use, whatever the venue's page embeds. Robert's rule: platforms are links only.
PLATFORM_HOST = re.compile(r"^https?://([a-z0-9-]+\.)*(cdninstagram\.com|fbcdn\.net|fbsbx\.com|yelpcdn\.com|"
                           r"tiktokcdn(-us)?\.com|pinimg\.com|twimg\.com|tripadvisor\.com|4sqi\.net|"
                           r"opentable\.com|resy\.com|toasttab\.com|doordash\.com|ubereats\.com|grubhub\.com)/"
                           r"|^https?://[a-z0-9.-]*(googleusercontent\.com|ggpht\.com)/(p|gps-cs|gps-cs-s|gps-proxy|grass-cs|geougc)/",
                           re.I)
# Inside any word of the file name too ("logoooo.png", "BlueRibbon-logo3.jpg", "YTfooter.png").
LOGO_INSIDE = ("logo", "wordmark")
REJECT_INSIDE = {"favicon": "icon", "sprite": "icon", "screenshot": "screenshot",
                 "artboard": "menu", "footer": "graphic", "placeholder": "graphic"}
REJECT_PHRASES = {"screen shot": "screenshot", "james beard": "award", "gift card": "graphic", "best of": "award",
                  "as seen": "award", "coming soon": "graphic", "video still": "graphic", "ai generated": "ai image",
                  "chat gpt": "ai image"}
PEOPLE = _words("chef chefs team staff owner owners founder founders portrait portraits headshot headshots people "
                "guest guests crowd family bartender bartenders server servers waiter waitress host hostess "
                "smiling posing selfie couple wedding bride groom profile avatar girl girls boy boys man men woman "
                "women person persons lady ladies guy guys kid kids child children baby friend friends customer "
                "customers diner diners hand hands holding grabbing eating drinking cheers toasting")
ROOM = _words("interior interiors room rooms space spaces shelf shelves seating seat booth booths banquette "
              "patio garden terrace rooftop courtyard counter storefront exterior facade lounge ambiance ambience "
              "inside window windows backroom barroom diningroom loft mezzanine fireplace chandelier tables")
ROOM_PHRASES = ("dining room", "bar room", "our space", "private dining", "the bar", "the room", "back room", "main room")
DRINK = _words("cocktail cocktails wine wines espresso coffee coffees latte lattes cappuccino cortado macchiato "
               "amaro spritz negroni martini margarita margaritas beer beers cider sake tea teas matcha juice "
               "juices smoothie smoothies soda drink drinks champagne prosecco mezcal tequila whiskey whisky bourbon gin "
               "vermouth aperitivo aperitif mocktail mocktails lemonade chai boba vino natty brew")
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
    "cheesecake brownie brownies macaron macarons muffin muffins scone scones sourdough loaf baguette "
    "appetizer appetizers entree entrees main mains snack snacks bite bites tasting cuisine cooked grilled fried "
    "roasted braised steamed broiled smoked baked")
# For restaurants, bars and cafes a food photo must name a dish or a cooking method (in the file
# name or the alt): an ingredient alone ("Tomatoes", "Anchovies", "Scallops") is usually prep or
# produce. Mousse, rillette and granita are left out on purpose (Robert dropped them at Via Carota).
DISH = _words(
    "dish dishes plate plates platter pasta pastas pizza pizzas pie salad salads soup soups stew burger burgers "
    "sandwich sandwiches dessert desserts cake cakes sushi ramen noodle noodles dumpling dumplings taco tacos burrito "
    "burritos pastry pastries croissant croissants donut donuts doughnut bagel bagels "
    "tart tarts gelato cookie cookies risotto gnocchi lasagna lasagne spaghetti ravioli focaccia bruschetta antipasti "
    "antipasto meatball meatballs crudo steak steaks ribs bbq toast curry kebab falafel hummus shawarma dimsum bao pho "
    "tempura sashimi nigiri omakase wings fries hotdog tiramisu cannoli carbonara cacio pepe ragu bolognese crostini "
    "arancini polenta oxtail brisket pastrami biscuit biscuits waffle waffles pancake pancakes omelette quiche crepe "
    "crepes dosa biryani tandoori bibimbap bulgogi udon soba gyoza katsu poke ceviche empanada empanadas arepa arepas "
    "tamale tamales mole guacamole nachos quesadilla churro churros flan baklava gyro souvlaki paella tapas cannelloni "
    "cheesecake brownie brownies macaron macarons muffin muffins scone scones appetizer appetizers entree entrees "
    "tasting pistou")
METHOD = _words("fried grilled roasted braised steamed broiled baked charred seared sauteed poached glazed stuffed "
                "toasted smoked")
# Ingredients, prep, tools and materials: never in a restaurant's, bar's or cafe's strip, also inside
# a styled file name ("15_I_FavaShucking", "35_EP_Barware", "1_9_AFWAC_Cheese_Glossary"). Shops differ.
PREP = _words("barware glassware utensil utensils tool tools prep preparation prepping shucking shucked raw butcher "
              "butchery produce ingredient ingredients pantry glossary process dough tinned mise")
PREP_NAME = _words("can cans tin tins")  # file name only: in alt text "can" is usually the verb
PREP_PHRASES = ("whole fish", "kitchen tools", "on ice", "en place")
PRODUCT = _words("merch tote shirt tshirt tee hoodie hat cap candle candles apparel product products ceramic ceramics "
                 "vase lamp chair stool clock duvet")
PEOPLE_PHRASES = ("meet the", "our team", "the team")

# File-name words that say nothing about the picture.
FILLER = _words("img image images photo photos pic pics picture dsc dscn dscf pxl mvimg screen final web banner "
                "featured feature hero slide slider copy edit edited untitled scaled min large small medium grande "
                "home test new header bg background cropped crop rgb cmyk hires lowres jpeg jpg png webp mg the and of "
                "with for nyc ny new york version v1 v2 v3 resized thumb thumbnail full size item main")

STYLED = re.compile(r"^\d+(?:_\d+)*_[A-Z]{1,6}_(?P<name>[^_].*?)_v\d+-\d+$")
# Phone snaps, and Instagram's own file names ("120986221_712576309468945_3587790969073858298_n")
SNAP = re.compile(r"(^|[^a-z])(img|dsc|dscn|dscf|pxl|mvimg|photo|image)[ _+\-]?\d+|^\d{9,}\.\d+\.|^\d{8,}_[0-9a-f]{8,}_[a-z]$"
                  r"|\d{6,}_\d{6,}_\d{6,}_n(?![a-z])"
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


GENERIC_ALT = re.compile(r"^(dish|image|img|photo|picture|pic|slide|slider|gallery|item|food|menu item|product|banner|"
                         r"hero|thumbnail|untitled|feature item|featured image)\s*(image\s*)?\d*$", re.I)


def _drop_venue(words: list[str], venue_stems: set[str]) -> list[str]:
    """Drop the venue's name where it appears as a name ("PuyaTaco_About", "peppinos-pizza-in-allendale"):
    a venue word next to another venue word. "margherita-pizza" at Peppinos keeps its pizza."""
    v = [_stem(w) in venue_stems for w in words]
    return [w for i, w in enumerate(words)
            if not (v[i] and ((i > 0 and v[i - 1]) or (i + 1 < len(words) and v[i + 1])))]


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
    # A caption is the venue's own label for this exact photo, never our guess (Robert, Dec 3).
    figcap = " ".join((im.get("figcaption") or "").split())
    if (not figcap or len(figcap.split()) > 12 or len(figcap) < 3
            or re.match(r"(photo(graph)?s?( by|:)|credit|courtesy|©|\(c\)|image (by|via))", figcap.lower())):
        figcap = ""
    vf = fold(venue).strip()
    generic_alt = (not alt or fold(alt).strip() in {vf, "feature item", "home", "image", "photo", "picture", "untitled",
                                                    "logo", "hero", "banner", "slide", "featured image"}
                   or fold(alt) == fold(stem) or len(alt) < 3 or bool(GENERIC_ALT.match(fold(alt).strip()))
                   or len(alt.split()) > 14)  # a sentence or a headline (news portals), not what the photo shows
    name_words = tokens(stem.replace("_", " "))
    alt_words = [] if generic_alt else tokens(alt)
    near_words = tokens(near)
    url_words = tokens(urllib.parse.urlsplit(src).path.rsplit("/", 1)[0])  # folders (/products/, /menu/...)
    name_text, alt_text = " ".join(name_words), " ".join(alt_words)
    out = {"src": src, "role": "other", "caption": None, "caption_from": None, "label": None, "styled": styled,
           "snap": snap, "score": 0.0, "reject": None}

    # ---- the venue's own logo: not a photo, kept as a cover fallback (SVG is fine for a logo).
    # A platform's or an award's logo ("yelp-logo", "jamesbeard_logo") is not the venue's.
    w, h = size_hint(im, src)
    any_words = name_words + tokens(alt) + near_words[:0]
    if ((any(x in LOGO for x in any_words) or any(x in fold(stem) for x in LOGO_INSIDE))
            and not any(x in REJECT["platform badge"] or x in REJECT["award"] for x in any_words)
            and ext not in ("gif", "ico", "bmp")):
        out.update(role="logo", reject="logo", ext=ext, w=w, h=h, kind=logo_kind(ext, w, h))
        return out

    # ---- not a photo of the place
    reason = None
    if PLATFORM_HOST.search(src):
        reason = "platform photo"
    elif ext in ("svg", "gif", "ico", "bmp", "tif", "tiff"):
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
    if not reason and w and min(w, h or w) < MIN_SIDE:
        reason = f"small ({w}x{h})"
    elif not reason and w and h and not ASPECT[0] <= w / h <= ASPECT[1]:
        reason = "aspect (banner or strip)"
    if not reason and SHOPIFY_SMALL.search(posixpath.basename(urllib.parse.urlsplit(src).path)):
        reason = "small (thumbnail size)"
    if not reason and not shop and (
            any(w in PREP or _stem(w) in PREP for w in name_words + alt_words)
            or any(w in PREP_NAME for w in name_words)
            or any(p in name_text or p in alt_text for p in PREP_PHRASES)):
        reason = "prep or ingredients"
    if reason:
        out["reject"] = reason
        return out

    # ---- what it shows: file name 2 (a styled name 6: it outvotes alt text, which is often wrong),
    # alt 2, heading above it 1, page 1
    wn = 6 if styled else 2
    venue_stems = {_stem(w) for w in tokens(venue) if len(w) >= 3 and w not in ("the", "and")}
    name_words, alt_words = _drop_venue(name_words, venue_stems), _drop_venue(alt_words, venue_stems)
    name_text, alt_text = " ".join(name_words), " ".join(alt_words)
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
    if not shop and best in ("food", "drink") and snap:
        out["reject"] = "phone snap (not a clean food or drink shot)"
        return out
    if not shop and best == "food" and not any(w in DISH or _stem(w) in DISH or w in METHOD
                                               for w in name_words + alt_words):
        out["reject"] = "not a dish (an ingredient alone, or can't tell)"
        return out

    # ---- caption: only the venue's own label. `label` (styled name, else alt, else a descriptive
    # name) is internal: it spots the same photo under another URL and helps debugging, never shown.
    if figcap:
        out["caption"], out["caption_from"] = figcap[:120], "figcaption"
    out["label"] = (caption if styled and caption else None) or (None if generic_alt else alt[:120]) or caption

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

def logo_kind(ext: str, w: int | None = None, h: int | None = None, alpha: bool | None = None) -> str:
    """"art" (full-bleed like a photo) or "badge" (centered on a tint, never cropped). SVG,
    transparent, small or oddly shaped logos are badges; a big, opaque JPG/WebP (or a PNG we know
    is opaque) is art. Unknown size: JPG/WebP art, the rest badges."""
    if ext == "svg" or alpha:
        return "badge"
    if w and h:
        if min(w, h) < MIN_SIDE or not 0.8 <= w / h <= ASPECT[1]:
            return "badge"
        return "art" if alpha is False or ext in ("jpg", "jpeg", "webp") else "badge"
    return "art" if ext in ("jpg", "jpeg", "webp") else "badge"


def _key(src: str) -> str:
    """Same picture, different URL (Squarespace repeats a file under a new id; size variants)."""
    stem, ext = basename(src)
    return SIZE_SUFFIX.sub("", stem).lower() + "." + ext


def pick(pages: list[tuple[str, str, list[dict]]], venue: str = "", shop: bool = False) -> dict:
    """pages: [(page_kind, page_url, images)] in page order (home first).
    -> {"photos": [every kept photo, best first], "cover": photo or None, "strip": [up to 5],
        "logos": [the venue's logos, best first], "rejected": {reason: n}}.
    Cover: the best room photo, else the best food photo, else drink (a shop: product before food).
    Strip: food and drink (a shop: products), 2 slots held for good drink photos, never the cover again."""
    seen, kept, rejected, logos = set(), [], {}, []
    vwords = [w for w in tokens(venue) if len(w) >= 4 and w not in ("restaurant", "cafe", "coffee", "shop", "store")]
    initials = "".join(w[0] for w in tokens(venue) if w not in ("the", "and", "of")) if venue else ""
    labels = set()  # the same photo at another size or under another id, labelled the same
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
            if j["role"] == "logo":
                # Best first: the share image (og:image is often exactly the logo), the venue's name
                # or initials in the file name ("VC_Logo"), early on the site.
                stem = fold(basename(src)[0]).replace("_", " ").replace("-", " ")
                flat = stem.replace(" ", "")
                s = 2 * bool(im.get("from")) + 2 * any(w in flat for w in vwords)
                s += 1 * bool(len(initials) >= 2 and initials in stem.split())
                logos.append({"src": src, "kind": j["kind"], "ext": j["ext"], "w": j["w"], "h": j["h"], "alpha": None,
                              "page": page_url, "from_og": bool(im.get("from")), "score": round(s - order * 0.01, 2)})
            if j["reject"]:
                r = j["reject"].split(" (")[0]
                rejected[r] = rejected.get(r, 0) + 1
                continue
            if j["role"] == "other":
                rejected["unknown subject"] = rejected.get("unknown subject", 0) + 1
                continue
            if j["label"] and j["label"].lower() in labels:
                continue
            if j["label"]:
                labels.add(j["label"].lower())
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
    logos.sort(key=lambda x: -x["score"])
    return {"photos": [slim(j) for j in kept], "cover": slim(cover) if cover else None,
            "strip": [slim(j) for j in strip], "logos": logos, "rejected": rejected}


def site_pages(ex: dict, home_url: str) -> list[tuple[str, str, list[dict]]]:
    """The (kind, url, images) list `pick` wants, from a web_sites extract."""
    pages = [("home", home_url, ex.get("images") or [])]
    for kind, sp in (ex.get("subpages") or {}).items():
        pages.append((kind, sp.get("url") or home_url, sp.get("images") or []))
    return pages


# ---------------------------------------------------------------------------------------------- bytes

def image_info(body: bytes) -> tuple[int | None, int | None, bool | None]:
    """(width, height, has transparency) from bytes we already hold; None where the header can't say."""
    size = image_size(body)
    w, h = size if size else (None, None)
    alpha = None
    if body[:8] == b"\x89PNG\r\n\x1a\n" and len(body) > 26:
        # colour type 4 or 6 carries alpha; a tRNS chunk (before the image data) makes a colour transparent
        idat = body.find(b"IDAT")
        alpha = body[25] in (4, 6) or b"tRNS" in body[:idat if idat > 0 else 4096]
    elif body[:2] == b"\xff\xd8":
        alpha = False
    elif body[:4] == b"RIFF" and body[8:12] == b"WEBP" and len(body) > 25:
        c = body[12:16]
        alpha = bool(body[20] & 0x10) if c == b"VP8X" else (bool(body[24] & 0x10) if c == b"VP8L" else False)
    elif body[:5] in (b"<?xml", b"<svg ") or b"<svg" in body[:300]:
        alpha = True  # an SVG has no background unless it draws one
    return w, h, alpha


THEME_COLOR = re.compile(rb"""<meta[^>]+(?:name|property)=["']?(?:theme-color|msapplication-TileColor)["']?[^>]*?content=["']?([^"'<>]{3,40})"""
                         rb"""|<meta[^>]+content=["']?([^"'<>]{3,40})["']?[^>]*?(?:name|property)=["']?(?:theme-color|msapplication-TileColor)""",
                         re.I)


def theme_color(html: bytes) -> str | None:
    """The site's <meta name="theme-color"> (or msapplication-TileColor), from a page we already hold."""
    m = THEME_COLOR.search(html[:300_000])
    if not m:
        return None
    c = (m.group(1) or m.group(2)).decode("ascii", "ignore").strip()
    return c if re.fullmatch(r"#[0-9a-fA-F]{3,8}|(rgb|hsl)a?\([0-9., %]+\)|[a-zA-Z]{3,20}", c) else None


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
