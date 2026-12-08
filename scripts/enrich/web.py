"""Stage `web`: each place's own website (tier 3 first, then tier 2).

Rules (non-negotiable):
  * robots.txt is obeyed (urllib.robotparser, cached per host; Crawl-delay honored up to 10 s).
  * User-Agent PinkyPlacesBot/0.1 (+https://pinky.expo.app/support/).
  * At most one request at a time per venue host, >= 1 s apart (shared image CDNs: 6 at a time,
    no gap); up to 160 global workers (sites are distinct hosts); 6 s timeouts;
    2 MB size cap; http/https only (redirects elsewhere are refused).
  * HTTP 429 means slow down, and we do. Shared hosting platforms (Shopify, Squarespace...) serve
    thousands of venue sites from one IP range and rate-limit them together, so each /24 has a
    Valve: Shopify and Squarespace start at 4 requests at a time, others are unlimited until two of
    their sites answer 429; then the range's limit halves and it pauses for Retry-After (30-60 s).
    A 429'd request is retried once after the wait; a site still at 429 is saved `rate_limited`
    and retried on the next run (Dec 3: the 128-worker run drew 722 of them, mostly Shopify).
  * The homepage plus up to 6 same-site pages when linked (3 menu pages, about, contact/hours,
    events/private dining), up to 2 menu PDFs and one cover image (Robert, Dec 3, 2026: "should be
    scraping and storing as much as possible").
  * Never fetched: Google Maps, Yelp, Instagram, TikTok, Facebook, Resy/OpenTable/Tock and other
    platforms (their links and IDs are recorded only), login/cart/account pages.
  * Extracted fields hold no personal data about individuals (no staff names, personal emails or
    reviews); business phone and email are fine. Every fetched page, PDF and cover image is also
    kept as-is (zlib) in a raw store outside OneDrive (RAW_DB), so new fields can be pulled later
    without visiting the site again.

Extracted: schema.org JSON-LD (Restaurant, LocalBusiness, BarOrPub, CafeOrCoffeeShop, Store,
Museum...): hours, priceRange, servesCuisine, menu, acceptsReservations, telephone, sameAs,
image, description, address, geo, foundingDate; OpenGraph and meta description; title; links to
booking, ordering, menus (PDFs: URL only), social, gift cards and events; "since 1914" phrases;
the cleaned visible text of every page (60 KB home, 30 KB others); every image on the page with
its alt text; the full JSON-LD (menus with items and prices, events). Dead, parked and redirected-away
sites are flagged in site_status.
"""

from __future__ import annotations

import email.utils
import http.client
import json
import os
import random
import re
import socket
import sqlite3
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
import zlib
from collections import defaultdict
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from html.parser import HTMLParser
from pathlib import Path

from core import STOP, UA, Progress, Run, connect, done_keys, fold, host_of, jdump, log, mark, now_iso
from photos import _key, image_size, judge, pick, site_pages

TIMEOUT = 6              # dead and stalled sites give their worker back sooner (was 10)
MAX_BYTES = 2_000_000
GAP = 1.0                # per venue site: never faster than this
MAX_WORKERS = 160        # sites are almost all different hosts, so workers scale the run
CDN_CONCURRENCY = 6      # parallel image fetches per shared CDN host (they serve millions of sites)
CDN = re.compile(r"(^|\.)(squarespace-cdn\.com|wixstatic\.com|cloudfront\.net|shopify\.com|shopifycdn\.com|"
                 r"cdn\.shopify\.com|wp\.com|cloudinary\.com|imgix\.net|googleusercontent\.com|ctfassets\.net|"
                 r"akamaized\.net|fastly\.net|bentobox\.com|getbento\.com|webflow\.com|website-files\.com|"
                 r"amazonaws\.com|azureedge\.net|popmenucloud\.com|"
                 r"godaddysites\.com|img1\.wsimg\.com|wsimg\.com|weebly\.com|editmysite\.com|squarespace\.com)$")
# Shared hosting platforms, by IPv4 /24 (see Valve). Shopify 23.227.38, Squarespace 198.185.159 and
# 198.49.23 answered 429 to many different venue sites at once on Dec 3, so they start throttled.
PLATFORM_START = {"23.227.38": 4, "198.185.159": 4, "198.49.23": 4}
PLATFORM_MAX = 16        # an adaptive limit grows back to this after a run of successes
COOL_MIN, COOL_MAX = 30.0, 60.0   # pause after a platform 429 (Retry-After, clamped)
HOST_429_GAP = 5.0       # a venue host that answered 429 gets at least this gap from then on
RETRY_AFTER_MAX = 600.0  # a host's Retry-After is waited out in full up to this; longer: try it next run
# Sites the last run couldn't read: they refused us (403, robots.txt), asked us to slow down (429),
# timed out or errored. `web --retry-unread` reads them again under the same rules (Dec 8).
UNREAD = ("blocked", "robots_disallowed", "robots_5xx", "rate_limited", "timeout", "error", "server_error")
TEXT_CAP = 60_000
PAGE_TEXT_CAP = 30_000
MAX_BIN = 8_000_000      # PDFs and images
LD_ALL_CAP = 400_000     # the full JSON-LD, all types
IMG_CAP = 60             # image URLs kept per page
CAPTURE = 2              # extract version: 1 = Dec 2 (3 pages, 8 KB); 2 = Dec 3 (everything)

# Sites we never fetch (links and IDs only).
NO_FETCH = re.compile(r"(^|\.)(google\.[a-z.]+|goo\.gl|g\.page|yelp\.[a-z.]+|instagram\.com|tiktok\.com|facebook\.com|fb\.com|"
                      r"resy\.com|opentable\.[a-z.]+|exploretock\.com|tock\.com|sevenrooms\.com|twitter\.com|x\.com|"
                      r"linktr\.ee|tripadvisor\.[a-z.]+|foursquare\.com|grubhub\.com|seamless\.com|doordash\.com|"
                      r"ubereats\.com|postmates\.com|caviar\.com|toasttab\.com|chownow\.com|slicelife\.com|"
                      r"menupages\.com|allmenus\.com|zomato\.com|timeout\.com|eater\.com|infatuation\.com|"
                      r"nytimes\.com|nymag\.com|yellowpages\.com|squareup\.com|square\.site|wa\.me|whatsapp\.com|"
                      r"youtube\.com|pinterest\.com|linkedin\.com|threads\.net|spotify\.com|apple\.com|amazon\.com|"
                      r"eventbrite\.com|ticketmaster\.com|seatgeek\.com|dice\.fm|nyc\.gov|ny\.gov|"
                      # Generated directory pages posing as the venue's site (Dec 3 review): Google Maps
                      # or Yelp data under ads, stock "covers". Not the venue's own site: links only.
                      r"edan\.io|jany\.io|keeq\.io|lany\.io|poi\.place|gaaq\.net|mybistro\.online|gastrobars\.com|"
                      r"bestcafes\.online|all-cafes\.com|restaurants-us\.com|netwaiter\.com|dinehere\.us|"
                      r"dine\.online|placeweb\.site|menu-res\.com|hub\.biz|business\.site|citysearch\.com|"
                      # Web portals typed in as a website (aol.com for a Jamaican restaurant): news, not the venue.
                      r"aol\.com|yahoo\.com|msn\.com|"
                      # Platforms' image hosts (an Instagram feed widget on the venue's page): never fetched.
                      r"cdninstagram\.com|fbcdn\.net|fbsbx\.com|yelpcdn\.com|tiktokcdn\.com|tiktokcdn-us\.com|"
                      r"pinimg\.com|twimg\.com|4sqi\.net)$")
# The home connection's ISP security filter (Spectrum Security Shield, run by CUJO) answers some
# domains with its own warning page: lapsed domains taken over by spammers, mostly. Not "parked".
ISP_BLOCK = re.compile(r"(^|\.)cujo\.io$")
# Google Maps place photos (generated directory pages point at them). Never fetched. A venue's own
# Blogger or Google Sites images on googleusercontent.com are its own site's and stay allowed.
MAPS_PHOTO = re.compile(r"^https?://[a-z0-9.-]*(googleusercontent\.com|ggpht\.com)/(p|gps-cs|gps-cs-s|gps-proxy|grass-cs|geougc)/", re.I)
PRIVATE_PATH = re.compile(r"/(login|log-in|signin|sign-in|account|my-account|cart|checkout|wp-admin|admin|register|password)(/|$|\?)", re.I)

BOOKING = [("resy", r"resy\.com"), ("opentable", r"opentable\.[a-z.]+"), ("tock", r"(exploretock|tock)\.com"),
           ("sevenrooms", r"sevenrooms\.com"), ("yelp", r"yelp\.com/reservations"), ("tablein", r"tablein\.com"),
           ("resos", r"resos\.com"), ("bookenda", r"bookenda\.com"), ("dojo", r"dojo\.app")]
ORDER = [("toast", r"toasttab\.com"), ("chownow", r"chownow\.com"), ("seamless", r"seamless\.com"),
         ("grubhub", r"grubhub\.com"), ("doordash", r"doordash\.com|order\.online"), ("ubereats", r"ubereats\.com"),
         ("slice", r"slicelife\.com"), ("caviar", r"trycaviar\.com|caviar\.com"), ("square", r"square\.site|squareup\.com/store"),
         ("clover", r"clover\.com/online-ordering"), ("menufy", r"menufy\.com"), ("beyondmenu", r"beyondmenu\.com"),
         ("owner", r"owner\.com|order\.owner"), ("popmenu", r"popmenu\.com/.*order"), ("bentobox", r"getbento\.com/.*order")]
SOCIAL = [("instagram", r"instagram\.com/([A-Za-z0-9_.]{1,30})/?(?:\?|$)"), ("tiktok", r"tiktok\.com/@([A-Za-z0-9_.]{1,30})"),
          ("facebook", r"facebook\.com/([A-Za-z0-9_.\-]{2,80})/?(?:\?|$)"), ("x", r"(?:twitter|x)\.com/([A-Za-z0-9_]{1,15})/?(?:\?|$)")]
SOCIAL_SKIP = {"p", "reel", "reels", "explore", "stories", "share", "sharer", "sharer.php", "intent", "home", "tr", "plugins",
               "dialog", "watch", "hashtag", "accounts", "legal", "privacy", "about", "help", "policies", "login"}

PARKED = re.compile(r"(this domain (name )?(is|may be) for sale|buy this domain|domain is parked|parked (free|domain)|"
                    r"hugedomains|sedo\.com|dan\.com|afternic|godaddy\.com/domainsearch|domain has expired|"
                    r"website expired|this site is currently unavailable|this website is currently unavailable|"
                    r"account (has been )?suspended|future home of something quite cool|welcome to nginx|"
                    r"apache2 (ubuntu|debian) default page|it works!|index of /|site not found|"
                    r"there isn't a github pages site here|domain (is )?not (configured|connected)|"
                    r"squarespace - claim this domain|this domain is registered|coming soon)", re.I)
PARK_HOSTS = re.compile(r"(^|\.)(hugedomains\.com|dan\.com|afternic\.com|sedo\.com|dropcatch\.com|atom\.com|"
                        r"godaddy\.com|parkingcrew\.net|bodis\.com|above\.com|sav\.com|uniregistry\.com|"
                        r"buydomains\.com|squadhelp\.com|brandbucket\.com|undeveloped\.com|epik\.com|"
                        r"domainmarket\.com|perfectdomain\.com|cujo\.io|namecheap\.com|spaceship\.com)$", re.I)
CLOSED_TEXT = re.compile(r"\b(permanently closed|we have closed|we are closed for good|closed (its|our) doors|"
                         r"has closed permanently|closing our doors|our (final|last) (day|night) of service|"
                         r"thank you for (\d+ )?(wonderful )?years)\b", re.I)
SINCE = re.compile(r"\b(?:since|est\.?|estd\.?|established(?: in)?|founded(?: in)?|opened(?: (?:its|our) doors)?(?: in)?|"
                   r"serving (?:new york|nyc|brooklyn|queens|the neighborhood)? ?since)\s*[:\-]?\s*((?:1[6-9]|20)\d\d)\b", re.I)
EMAIL = re.compile(r"^mailto:([A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})", re.I)
GENERIC_LOCAL = re.compile(r"^(info|hello|hi|contact|events?|reservations?|reserve|book|bookings?|private|privateevents|"
                           r"catering|press|media|office|team|general|orders?|shop|store|sales|inquiries|enquiries|"
                           r"admin|mail|support|careers|jobs|hr|gift|giftcards|manager|management|eat|drink|dine|"
                           r"[a-z]*(nyc|bar|restaurant|cafe|kitchen|pizza|bakery|shop|gallery|museum))$", re.I)

LD_TYPES = {"restaurant", "foodestablishment", "localbusiness", "barorpub", "cafeorcoffeeshop", "bakery", "store",
            "museum", "nightclub", "musicvenue", "winery", "brewery", "icecreamshop", "touristattraction", "park",
            "fastfoodrestaurant", "distillery", "artgallery", "clothingstore", "bookstore", "liquorstore",
            "entertainmentbusiness", "performingartstheater", "organization", "place", "civicstructure",
            "landmarksorhistoricalbuildings", "zoo", "aquarium", "shoestore", "jewelrystore", "florist",
            "grocerystore", "homegoodsstore", "furniturestore", "comedyclub", "theater", "movietheater"}
LD_FIELDS = ("name", "openingHours", "openingHoursSpecification", "priceRange", "servesCuisine", "menu", "hasMenu",
             "acceptsReservations", "telephone", "sameAs", "image", "description", "address", "geo", "foundingDate",
             "url", "email", "logo", "currenciesAccepted", "paymentAccepted", "smokingAllowed", "amenityFeature",
             "starRating", "isAccessibleForFree", "publicAccess", "specialOpeningHoursSpecification")


# ---------------------------------------------------------------------------------------------- HTTP

class _NoBadRedirect(urllib.request.HTTPRedirectHandler):
    max_redirections = 6

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urllib.parse.urlsplit(newurl).scheme not in ("http", "https"):
            raise urllib.error.HTTPError(newurl, code, "redirect to non-http scheme", headers, fp)
        # A venue site that redirects to Facebook, Instagram, Google, Resy… is never followed (Dec 4: the
        # retry pass had stored 18 such pages). The error carries the target, so site_status() still
        # files the site as "redirected_platform".
        if NO_FETCH.search(host_of(newurl)) or MAPS_PHOTO.search(newurl) or PRIVATE_PATH.search(newurl.lower()):
            raise urllib.error.HTTPError(newurl, code, "redirect to a platform or a login", headers, fp)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_ctx_ok = ssl.create_default_context()
_ctx_lax = ssl.create_default_context()
_ctx_lax.check_hostname = False
_ctx_lax.verify_mode = ssl.CERT_NONE
OPENER = urllib.request.build_opener(_NoBadRedirect, urllib.request.HTTPSHandler(context=_ctx_ok))
OPENER_LAX = urllib.request.build_opener(_NoBadRedirect, urllib.request.HTTPSHandler(context=_ctx_lax))


class Fetch:
    __slots__ = ("url", "final_url", "status", "ctype", "body", "error", "kind", "retry_after", "challenge")

    def __init__(self, url):
        self.url, self.final_url, self.status, self.ctype, self.body, self.error, self.kind = url, None, 0, "", b"", None, ""
        self.retry_after = 0.0
        self.challenge = False  # a bot check (Vercel Security Checkpoint), not "slow down"

    def as_dict(self):
        return {"url": self.url, "final_url": self.final_url, "status": self.status, "content_type": self.ctype,
                "error": self.error, "kind": self.kind, "bytes": len(self.body)}


class Valve:
    """Requests in flight to one shared hosting IP range (/24). `limit` None = unlimited. When two
    different sites in the range answer 429 within 2 minutes, the limit halves (from what was in
    flight) and the range pauses; 50 successes in a row let one more through, up to PLATFORM_MAX."""

    def __init__(self, limit: int | None):
        self.cv = threading.Condition()
        self.limit, self.busy, self.until, self.streak = limit, 0, 0.0, 0
        self.recent: list[tuple[float, str]] = []

    def acquire(self) -> None:
        with self.cv:
            while True:
                wait_s = self.until - time.time()
                if wait_s <= 0 and (self.limit is None or self.busy < self.limit):
                    self.busy += 1
                    return
                self.cv.wait(timeout=min(wait_s, 1.0) if wait_s > 0 else 1.0)

    def release(self, host: str, f) -> None:
        with self.cv:
            self.busy -= 1
            status = getattr(f, "status", 0)
            if status == 429 and not getattr(f, "challenge", False):
                now = time.time()
                self.recent = [(t, h) for t, h in self.recent if now - t < 120] + [(now, host)]
                if len({h for _, h in self.recent}) >= 2:  # the platform, not one site, is saying it
                    self.limit = max(1, (self.limit or self.busy + 1) // 2)
                    self.until = max(self.until, now + min(max(f.retry_after, COOL_MIN), COOL_MAX))
                    self.streak = 0
            elif status and status < 400:
                self.streak += 1
                if self.limit is not None and self.limit < PLATFORM_MAX and self.streak >= 50:
                    self.limit, self.streak = self.limit + 1, 0
            self.cv.notify_all()


_ip_key: dict[str, str | None] = {}


def platform_of(host: str) -> str | None:
    """The host's IPv4 /24 ('23.227.38'), cached; None when it doesn't resolve."""
    if host in _ip_key:
        return _ip_key[host]
    try:
        infos = socket.getaddrinfo(host, 443, socket.AF_INET, socket.SOCK_STREAM)
        key = ".".join(infos[0][4][0].split(".")[:3]) if infos else None
    except (OSError, UnicodeError, IndexError):
        key = None
    _ip_key[host] = key
    return key


class HostGate:
    """One request at a time per host, at least `gap` seconds apart; and per shared hosting IP
    range, a Valve."""

    def __init__(self):
        self._locks: dict[str, threading.Lock] = {}
        self._last: dict[str, float] = {}
        self._delay: dict[str, float] = {}
        self._until: dict[str, float] = {}  # a host's Retry-After: nothing to it before this time
        self._sems: dict[str, threading.BoundedSemaphore] = {}
        self._valves: dict[str, Valve] = {}
        self._mu = threading.Lock()

    def valve(self, key: str | None) -> Valve | None:
        if not key:
            return None
        with self._mu:
            return self._valves.setdefault(key, Valve(PLATFORM_START.get(key)))

    def valves(self) -> dict[str, tuple]:
        """Throttled ranges: {key: (limit, in flight)} for the log."""
        with self._mu:
            return {k: (v.limit, v.busy) for k, v in self._valves.items() if v.limit is not None}

    def lock(self, host: str) -> threading.Lock:
        with self._mu:
            return self._locks.setdefault(host, threading.Lock())

    def _cdn(self, host: str) -> threading.BoundedSemaphore:
        with self._mu:
            return self._sems.setdefault(host, threading.BoundedSemaphore(CDN_CONCURRENCY))

    def set_delay(self, host: str, d: float) -> None:
        self._delay[host] = d

    def run(self, host: str, fn):
        if CDN.search(host):  # shared image CDNs serve the whole web: a few at a time, no gap
            with self._cdn(host):
                return fn()
        with self.lock(host):
            wait_s = max(self._last.get(host, 0) + self._delay.get(host, GAP), self._until.get(host, 0)) - time.time()
            if wait_s > 0:
                time.sleep(wait_s)
            v = self.valve(platform_of(host))
            if v:
                v.acquire()
            f = None
            try:
                f = fn()
                return f
            finally:
                self._last[host] = time.time()
                if v:
                    v.release(host, f)
                if getattr(f, "status", 0) == 429 and not f.challenge:  # this site, too, gets a longer gap from now on
                    self._delay[host] = max(self._delay.get(host, GAP), min(max(f.retry_after, HOST_429_GAP), 10.0))
                    if f.retry_after:  # and its next request waits as long as it asked
                        self._until[host] = time.time() + f.retry_after


GATE = HostGate()


def _raw_get(url: str, lax: bool = False, binary: bool = False) -> Fetch:
    f = Fetch(url)
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,application/xhtml+xml,*/*;q=0.5",
                                               "Accept-Language": "en-US,en;q=0.8"})
    try:
        with (OPENER_LAX if lax else OPENER).open(req, timeout=TIMEOUT) as r:
            f.final_url, f.status = r.geturl(), r.status
            f.ctype = (r.headers.get("Content-Type") or "").lower()
            if binary and ("pdf" in f.ctype or f.ctype.startswith("image/") or "octet-stream" in f.ctype):
                f.body = r.read(MAX_BIN)
            elif "html" in f.ctype or "xml" in f.ctype or not f.ctype or "text/plain" in f.ctype:
                f.body = r.read(MAX_BYTES)
    except urllib.error.HTTPError as e:
        f.status, f.final_url, f.error = e.code, e.geturl() if hasattr(e, "geturl") else url, f"http {e.code}"
        if e.code == 429:
            f.retry_after = _retry_after(e.headers.get("Retry-After") if e.headers else None)
        # A 429 that is a bot check (Vercel's Security Checkpoint: "X-Vercel-Mitigated: challenge";
        # Cloudflare's "cf-mitigated: challenge") means no bots, not "slow down". Dec 8: 117 venue
        # sites on Vercel answered every request so and held the whole /24's valve shut. It's a
        # refusal: never solved or retried, filed "blocked".
        if e.headers and "challenge" in ((e.headers.get("X-Vercel-Mitigated") or "") + (e.headers.get("cf-mitigated") or "")).lower():
            f.challenge, f.error = True, f"http {e.code} challenge"
    except urllib.error.URLError as e:
        reason = e.reason
        if isinstance(reason, ssl.SSLError) or "CERTIFICATE" in str(reason).upper() or "SSL" in str(reason).upper():
            f.error = "ssl"
        elif isinstance(reason, socket.gaierror) or "getaddrinfo" in str(reason) or "Name or service" in str(reason):
            f.error = "dns"
        elif isinstance(reason, (TimeoutError, socket.timeout)) or "timed out" in str(reason):
            f.error = "timeout"
        elif isinstance(reason, ConnectionRefusedError) or "refused" in str(reason).lower():
            f.error = "refused"
        else:
            f.error = f"url {str(reason)[:120]}"
    except (TimeoutError, socket.timeout):
        f.error = "timeout"
    except ssl.SSLError:
        f.error = "ssl"
    except (http.client.HTTPException, ConnectionError, OSError, ValueError) as e:
        f.error = f"{type(e).__name__} {str(e)[:100]}"
    return f


def _retry_after(v: str | None) -> float:
    """Seconds from a Retry-After header (delta-seconds or an HTTP date); 0 when absent or odd."""
    if not v:
        return 0.0
    v = v.strip()
    if v.isdigit():
        return float(v)
    try:
        return max(0.0, email.utils.parsedate_to_datetime(v).timestamp() - time.time())
    except (TypeError, ValueError, IndexError, OverflowError):
        return 0.0


def polite_get(url: str, binary: bool = False) -> Fetch:
    host = host_of(url)
    f = GATE.run(host, lambda: _raw_get(url, binary=binary))
    # Told to slow down: the gate waits out Retry-After (or a longer gap), then one more try. A wait
    # over RETRY_AFTER_MAX is left for the next run rather than holding a worker.
    if f.status == 429 and not f.challenge and not STOP.is_set() and f.retry_after <= RETRY_AFTER_MAX:
        f = GATE.run(host, lambda: _raw_get(url, binary=binary))
    if f.error == "ssl":  # small restaurant sites often have broken chains; the content is public
        f2 = GATE.run(host, lambda: _raw_get(url, lax=True, binary=binary))
        if not f2.error or f2.status:
            f2.error = (f2.error or "") + " (cert not verified)" if f2.error else None
            f2.kind = "ssl_lax"
            return f2
    return f


_robots: dict[str, urllib.robotparser.RobotFileParser | str] = {}
_robots_mu = threading.Lock()


def robots_for(url: str):
    """The parsed robots.txt for this URL's origin, or a string reason ('dead:...', '5xx')."""
    sp = urllib.parse.urlsplit(url)
    origin = f"{sp.scheme}://{sp.netloc}"
    with _robots_mu:
        if origin in _robots:
            return _robots[origin]
    f = polite_get(origin + "/robots.txt")
    rp = urllib.robotparser.RobotFileParser()
    if f.error in ("dns", "refused"):
        res: object = f"dead:{f.error}"
    elif f.error and not f.status:
        res = f"unreachable:{f.error}"
    elif f.status in (401, 403):
        rp.disallow_all = True
        res = rp
    elif f.challenge:  # a bot check on robots.txt: the whole site refuses bots
        res = "challenge"
    elif f.status == 429:  # still told to slow down after the retry: try the whole site next run
        res = "rate_limited"
    elif f.status >= 500:
        res = "5xx"
    elif f.status == 200 and f.body and b"<html" not in f.body[:500].lower():
        rp.parse(f.body.decode("utf-8", "replace").splitlines())
        res = rp
        try:
            cd = rp.crawl_delay("PinkyPlacesBot") or rp.crawl_delay("*")
            if cd:
                GATE.set_delay(host_of(url), min(max(float(cd), GAP), 10.0))
        except (TypeError, ValueError):
            pass
    else:
        rp.allow_all = True
        res = rp
    with _robots_mu:
        _robots[origin] = res  # type: ignore[assignment]
    return res


def allowed(url: str) -> tuple[bool, str]:
    rp = robots_for(url)
    if isinstance(rp, str):
        return False, rp
    return rp.can_fetch("PinkyPlacesBot", url), "robots"


# ---------------------------------------------------------------------------------------------- HTML

class PageParser(HTMLParser):
    SKIP = {"script", "style", "noscript", "svg", "template", "head", "iframe", "canvas", "select", "option"}
    BLOCK = {"p", "div", "br", "li", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "tr", "td", "header",
             "footer", "nav", "ul", "ol", "table", "address", "main", "aside", "dd", "dt", "blockquote"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title, self.meta, self.og = "", {}, {}
        self.ld: list[str] = []
        self.links: list[tuple[str, str]] = []
        self.text: list[str] = []
        self.canonical = None
        self.images: list[dict] = []
        self._skip = 0
        self._in_title = self._in_ld = False
        self._ld_buf: list[str] = []
        self._a_href: str | None = None
        self._a_text: list[str] = []
        self._text_len = 0
        self._in_h = False
        self._h_buf: list[str] = []
        self.last_heading = ""
        # Open <figure>s: where their images start and their caption's text. A <figcaption> (or a
        # block whose class says caption) labels the photo when the figure holds just that one.
        self._figs: list[dict] = []
        self._cap_tag: str | None = None
        self._cap_n = 0

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "script" and "ld+json" in a.get("type", "").lower():
            self._in_ld, self._ld_buf = True, []
            return
        if tag == "meta":
            prop = (a.get("property") or a.get("name") or "").lower()
            if prop.startswith(("og:", "twitter:")):
                self.og.setdefault(prop, a.get("content", ""))
            elif prop in ("description", "keywords", "generator", "author", "theme-color"):  # theme-color: a logo badge's tint
                self.meta.setdefault(prop, a.get("content", ""))
        elif tag == "link" and "canonical" in a.get("rel", "").lower():
            self.canonical = a.get("href")
        elif tag == "title":
            self._in_title = True
        elif tag == "a":
            self._a_href, self._a_text = a.get("href"), [a.get("aria-label", ""), a.get("title", "")]
        elif tag in ("h1", "h2", "h3", "h4"):
            self._in_h, self._h_buf = True, []
        elif tag == "figure":
            self._figs.append({"start": len(self.images), "cap": []})
        if self._cap_tag == tag:
            self._cap_n += 1
        elif self._figs and self._cap_tag is None and tag not in ("img", "source", "br", "hr", "input", "figure") and (
                tag == "figcaption" or "caption" in a.get("class", "").lower()):
            self._cap_tag, self._cap_n = tag, 1
        if tag in ("img", "source") and len(self.images) < IMG_CAP * 2:
            src = a.get("src") or a.get("data-src") or a.get("data-lazy-src") or a.get("data-image") or ""
            srcset = a.get("srcset") or a.get("data-srcset") or ""
            sw = None
            if srcset:  # the widest candidate
                best, bw = None, -1
                for part in srcset.split(","):
                    bits = part.strip().split()
                    if not bits:
                        continue
                    w = bits[1] if len(bits) > 1 else "1w"
                    try:
                        n = float(w.rstrip("wx"))
                    except ValueError:
                        n = 0
                    if n > bw:
                        best, bw = bits[0], n
                src = best or src
                sw = int(bw) if best and bw > 4 else None  # a "1200w" descriptor: the file's width
            if src and not src.startswith("data:"):
                im = {"src": src[:600], "alt": (a.get("alt") or "")[:200],
                      "w": a.get("width") or None, "h": a.get("height") or None}
                if sw:
                    im["sw"] = sw
                if self.last_heading:
                    im["near"] = self.last_heading  # the heading above it: "Cocktails", "Our space"
                self.images.append(im)
        if tag in self.SKIP:
            self._skip += 1
        if tag in self.BLOCK:
            self.text.append("\n")

    def handle_endtag(self, tag):
        if tag == "script" and self._in_ld:
            self._in_ld = False
            self.ld.append("".join(self._ld_buf))
            return
        if tag == "title":
            self._in_title = False
        elif tag in ("h1", "h2", "h3", "h4") and self._in_h:
            self._in_h = False
            self.last_heading = " ".join(" ".join(self._h_buf).split())[:120]
        if tag == self._cap_tag:
            self._cap_n -= 1
            if self._cap_n <= 0:
                self._cap_tag = None
        if tag == "figure" and self._figs:
            f = self._figs.pop()
            cap = " ".join(" ".join(f["cap"]).split())[:160]
            ims = self.images[f["start"]:]
            if cap and ims and len({_key(i["src"]) for i in ims}) == 1:  # one photo (a <picture> repeats it)
                for i in ims:
                    i.setdefault("figcaption", cap)
        elif tag == "a" and self._a_href is not None:
            self.links.append((self._a_href, " ".join(t for t in self._a_text if t).strip()[:80]))
            self._a_href = None
        if tag in self.SKIP and self._skip:
            self._skip -= 1
        if tag in self.BLOCK:
            self.text.append("\n")

    def handle_data(self, data):
        if self._in_ld:
            self._ld_buf.append(data)
            return
        if self._in_title:
            self.title += data
            return
        if self._a_href is not None:
            self._a_text.append(data.strip())
        if self._in_h:
            self._h_buf.append(data)
        if self._cap_tag and self._figs:
            self._figs[-1]["cap"].append(data)
        if not self._skip and self._text_len < 60_000:
            s = data.strip()
            if s:
                self.text.append(s + " ")
                self._text_len += len(s)


def clean_text(parts: list[str], cap: int) -> str:
    raw = "".join(parts)
    lines, seen = [], set()
    for ln in raw.split("\n"):
        ln = re.sub(r"\s+", " ", ln).strip()
        if len(ln) < 3 or ln.lower() in seen:
            continue
        if re.search(r"(cookie|javascript|©|copyright|all rights reserved|privacy policy|powered by)", ln, re.I) and len(ln) < 200:
            continue
        seen.add(ln.lower())
        lines.append(ln)
    out = "\n".join(lines)
    return out[:cap]


def decode(body: bytes, ctype: str) -> str:
    m = re.search(r"charset=([\w\-]+)", ctype)
    enc = m.group(1) if m else None
    if not enc:
        m = re.search(rb"<meta[^>]+charset=[\"']?([\w\-]+)", body[:4096], re.I)
        enc = m.group(1).decode("ascii", "ignore") if m else "utf-8"
    try:
        return body.decode(enc, "replace")
    except LookupError:
        return body.decode("utf-8", "replace")


def ld_all(blobs: list[str]) -> list:
    """Every JSON-LD blob on the page, parsed, any type (menus, events, offers), capped in size."""
    out, size = [], 0
    for b in blobs:
        b = b.strip().strip(";")
        if not b:
            continue
        try:
            o = json.loads(b)
        except json.JSONDecodeError:
            try:
                o = json.loads(re.sub(r",\s*([}\]])", r"\1", b.replace("\n", " ").replace("\r", " ")))
            except json.JSONDecodeError:
                continue
        n = len(jdump(o))
        if size + n > LD_ALL_CAP:
            break
        out.append(o)
        size += n
    return out


def ld_nodes(blobs: list[str]) -> list[dict]:
    out = []

    def walk(o):
        if isinstance(o, list):
            for x in o:
                walk(x)
        elif isinstance(o, dict):
            if "@graph" in o:
                walk(o["@graph"])
            t = o.get("@type")
            ts = [t] if isinstance(t, str) else t if isinstance(t, list) else []
            if any(isinstance(x, str) and x.lower() in LD_TYPES for x in ts):
                out.append(o)
    for b in blobs:
        b = b.strip().strip(";")
        if not b:
            continue
        try:
            walk(json.loads(b))
        except json.JSONDecodeError:
            try:  # common breakage: raw newlines / trailing commas
                walk(json.loads(re.sub(r",\s*([}\]])", r"\1", b.replace("\n", " ").replace("\r", " "))))
            except json.JSONDecodeError:
                continue
    return out


def ld_pick(nodes: list[dict]) -> dict:
    """The most specific business node's useful fields (businesses before Organization/Place)."""
    def rank(n):
        t = n.get("@type")
        t = (t[0] if isinstance(t, list) and t else t or "").lower()
        return 0 if t not in ("organization", "place", "localbusiness") else 1 if t == "localbusiness" else 2
    out: dict = {}
    for n in sorted(nodes, key=rank):
        for k in LD_FIELDS:
            if k in n and k not in out and n[k] not in (None, "", [], {}):
                v = n[k]
                if k == "hasMenu" and isinstance(v, dict):  # keep a menu's URL, not the full item list
                    v = v.get("url") or v.get("@id") or (v.get("name") if isinstance(v.get("name"), str) else None)
                out[k] = v
        out.setdefault("@type", n.get("@type"))
    s = jdump(out)
    if len(s) > 20_000:  # a giant embedded menu: drop the bulky bits
        for k in ("amenityFeature", "image", "hasMenu", "menu"):
            if k in out and len(jdump(out[k])) > 2000:
                out[k] = "(trimmed)"
    return out


def classify_links(links: list[tuple[str, str]], base: str) -> dict:
    site = host_of(base)
    res: dict = {"booking": [], "order": [], "menu": [], "menu_pdf": [], "social": {}, "gift": [], "events": [],
                 "about": [], "emails": [], "phones": [], "internal_menu": [], "internal_about": [],
                 "internal_contact": [], "internal_events": []}
    seen = set()
    for href, text in links:
        href = (href or "").strip()
        if not href or href.startswith("#") or href.lower().startswith("javascript:"):
            continue
        m = EMAIL.match(href)
        if m:
            e = m.group(1).lower()
            if GENERIC_LOCAL.match(e.split("@")[0]) and e not in res["emails"]:
                res["emails"].append(e)  # business inboxes only, never a person's address
            continue
        if href.lower().startswith("tel:"):
            t = re.sub(r"[^\d+]", "", href[4:])
            if len(t) >= 10 and t not in res["phones"]:
                res["phones"].append(t)
            continue
        url = urllib.parse.urljoin(base, href)
        if urllib.parse.urlsplit(url).scheme not in ("http", "https") or url in seen:
            continue
        seen.add(url)
        low, tl = url.lower(), (text or "").lower()
        h = host_of(url)
        for name, pat in BOOKING:
            if re.search(pat, low):
                res["booking"].append({"provider": name, "url": url[:400]})
        for name, pat in ORDER:
            if re.search(pat, low):
                res["order"].append({"provider": name, "url": url[:400]})
        for name, pat in SOCIAL:
            sm = re.search(pat, url)
            if sm and sm.group(1).lower() not in SOCIAL_SKIP and name not in res["social"]:
                res["social"][name] = sm.group(1)
        same = h == site or h.endswith("." + site) or site.endswith("." + h)
        is_pdf = low.split("?")[0].endswith(".pdf")
        if "menu" in tl or re.search(r"/(menus?|food|drinks?|dinner|lunch|brunch|carta)(\b|/|\.|-|$)", low):
            if is_pdf:
                res["menu_pdf"].append(url[:400])
            elif same and not PRIVATE_PATH.search(low):
                res["internal_menu"].append(url[:400])
            elif "menu" in tl or "menu" in low:  # off-site menus (Popmenu, BentoBox, a sister site) by name only
                res["menu"].append(url[:400])
        if re.search(r"gift", tl) or re.search(r"gift-?cards?|giftup|gift\.", low):
            res["gift"].append(url[:400])
        if re.search(r"\b(events?|private (dining|events?)|parties)\b", tl) or re.search(r"/(private-)?(events?|parties|private-dining)(/|$)", low):
            res["events"].append(url[:400])
        if same and (re.search(r"\b(about|our story|story|history|who we are)\b", tl) or re.search(r"/(about|about-us|our-story|story|history)(/|$|\.)", low)):
            if not PRIVATE_PATH.search(low):
                res["internal_about"].append(url[:400])
        if same and not is_pdf and not PRIVATE_PATH.search(low):
            if re.search(r"\b(contact|location|locations|hours|visit|find us|directions)\b", tl) or re.search(r"/(contact|contact-us|locations?|hours|visit|find-us|directions)(/|$|\.)", low):
                res["internal_contact"].append(url[:400])
            if re.search(r"\b(events?|private (dining|events?)|parties|catering|happenings|calendar)\b", tl) or re.search(r"/(private-)?(events?|parties|private-dining|catering|calendar|happenings)(/|$|\.)", low):
                res["internal_events"].append(url[:400])
    for k in ("booking", "order"):
        uniq, s = [], set()
        for x in res[k]:
            if x["url"] not in s:
                s.add(x["url"]); uniq.append(x)
        res[k] = uniq[:5]
    for k in ("menu", "menu_pdf", "gift", "events", "internal_menu", "internal_about", "internal_contact", "internal_events", "emails", "phones"):
        res[k] = list(dict.fromkeys(res[k]))[:5]
    return res


def parse_page(body: bytes, ctype: str, base: str) -> dict:
    p = PageParser()
    try:
        p.feed(decode(body, ctype))
        p.close()
    except Exception:  # noqa: BLE001  html.parser is forgiving; keep what we got
        pass
    nodes = ld_nodes(p.ld)
    text = clean_text(p.text, 60_000)
    since = []
    for m in SINCE.finditer(text):
        y = int(m.group(1))
        if 1650 <= y <= 2026:
            ctx = text[max(0, m.start() - 60): m.end() + 30].replace("\n", " ")
            since.append({"year": y, "context": ctx})
    return {"title": re.sub(r"\s+", " ", p.title).strip()[:300], "meta": {k: v[:600] for k, v in p.meta.items()},
            "og": {k: v[:600] for k, v in p.og.items()}, "canonical": p.canonical, "jsonld": ld_pick(nodes) if nodes else {},
            "jsonld_types": sorted({str(n.get("@type")) for n in nodes})[:10], "links": classify_links(p.links, base),
            "since": since[:5], "closed_text": [m.group(0) for m in CLOSED_TEXT.finditer(text)][:3], "text": text,
            "images": _images(p, base), "jsonld_all": ld_all(p.ld)}


def _images(p: "PageParser", base: str) -> list[dict]:
    out, seen = [], set()
    for k in ("og:image", "og:image:url", "og:image:secure_url", "twitter:image"):
        if p.og.get(k):
            u = urllib.parse.urljoin(base, p.og[k].strip())
            if u not in seen:
                seen.add(u); out.append({"src": u[:600], "alt": "", "from": k})
    for im in p.images:
        u = urllib.parse.urljoin(base, im["src"].strip())
        if u in seen or not u.startswith("http") or re.search(r"(pixel|spacer|blank|1x1|tracking|logo-?small)\.(gif|png)", u, re.I):
            continue
        seen.add(u)
        out.append({**im, "src": u[:600]})
        if len(out) >= IMG_CAP:
            break
    return out


# ---------------------------------------------------------------------------------------------- one site

def normalize(url: str | None) -> str | None:
    if not url:
        return None
    url = re.sub(r"[​-‍﻿\s]", "", url.strip())
    if not url:
        return None
    if not re.match(r"^https?://", url, re.I):
        url = "http://" + url.lstrip("/")
    sp = urllib.parse.urlsplit(url)
    if sp.scheme.lower() not in ("http", "https") or not sp.hostname:
        return None
    q = "&".join(kv for kv in sp.query.split("&") if kv and not kv.lower().startswith(("utm_", "fbclid", "gclid", "y_source")))
    path = sp.path or "/"
    return urllib.parse.urlunsplit((sp.scheme.lower(), sp.netloc.lower(), path, q, ""))


def name_in_host(name: str, host: str) -> bool:
    h = host.replace("-", "").replace(".", "")
    for w in fold(name).split():
        if len(w) >= 4 and w in h:
            return True
    return False


def site_status(home: Fetch, page: dict | None, orig_host: str, names: list[str]) -> str:
    if home.error in ("dns", "refused") or (home.error and home.error.startswith(("url", "ConnectionResetError"))):
        return "dead"
    fh = host_of(home.final_url or home.url)
    if ISP_BLOCK.search(fh):
        return "isp_blocked"
    if PARK_HOSTS.search(fh):
        return "parked"
    if home.status in (404, 410):
        return "dead" if urllib.parse.urlsplit(home.final_url or home.url).path in ("", "/") else "broken_link"
    if home.status and home.status >= 500:
        return "server_error"
    if home.status == 429 and home.challenge:
        return "blocked"
    if home.status == 429:
        return "rate_limited"
    if home.status in (401, 403) or home.error == "timeout":
        return "blocked" if home.status else "timeout"
    if home.error and not home.status:
        return "error"
    if page is not None:
        txt = (page.get("title", "") + " " + page.get("text", "")[:3000])
        if PARKED.search(txt) and len(page.get("text", "")) < 3000:
            return "parked"
        if not page.get("text") and not page.get("og") and not page.get("jsonld"):
            return "empty"
    if fh and fh != orig_host and not fh.endswith("." + orig_host) and not orig_host.endswith("." + fh):
        if NO_FETCH.search(fh):
            return "redirected_platform"
        if any(name_in_host(n, fh) for n in names) or any(name_in_host(n, orig_host) and n and fold(n).split()[0] in fh for n in names):
            return "ok"
        return "redirected"
    return "ok"


def _keep(res: dict, f: Fetch) -> None:
    """Queue a fetched body for the raw store, compressed here on the worker (zlib lets go of the
    GIL), so the main thread only writes."""
    if f.body:
        res["raw"].append((f.final_url or f.url, f.kind, f.status, f.ctype, len(f.body), zlib.compress(f.body, 6)))


def _fetchable(u: str) -> bool:
    return (u.startswith("http") and not NO_FETCH.search(host_of(u)) and not PRIVATE_PATH.search(u.lower())
            and not MAPS_PHOTO.search(u))


def fetch_site(url: str, names: list[str]) -> dict:
    res: dict = {"url": url, "pages": [], "site_status": None, "error": None, "extract": {}, "text": "", "raw": []}
    if STOP.is_set():
        res["site_status"] = "stopped"
        return res
    host = host_of(url)
    if NO_FETCH.search(host):
        res["site_status"] = "platform"
        res["extract"] = {"links": classify_links([(url, "")], url), "v": CAPTURE}
        return res
    ok, why = allowed(url)
    if not ok:
        res["site_status"] = ("dead" if why.startswith("dead") else "timeout" if why.startswith("unreachable")
                              else "rate_limited" if why == "rate_limited" else "robots_5xx" if why == "5xx"
                              else "blocked" if why == "challenge" else "robots_disallowed")
        res["error"] = why
        return res
    home = polite_get(url)
    home.kind = (home.kind + " home").strip()
    res["pages"].append(home.as_dict())
    _keep(res, home)
    page = None
    if home.body:
        base = home.final_url or url
        page = parse_page(home.body, home.ctype, base)
    res["site_status"] = site_status(home, page, host, names)
    res["status"], res["final_url"], res["content_type"], res["error"] = home.status, home.final_url, home.ctype, home.error
    if page is None:
        return res
    res["text"] = page.pop("text")[:TEXT_CAP]
    ex = page
    ex["v"] = CAPTURE
    if res["site_status"] == "ok":
        homeu = (home.final_url or url).split("#")[0].rstrip("/")
        links = ex["links"]
        # Up to 6 more same-site pages. The first menu and about keep their old keys ("menu", "about").
        plan = [("internal_menu", "menu", 3), ("internal_about", "about", 1), ("internal_contact", "contact", 1), ("internal_events", "events", 1)]
        extra, taken = [], {homeu}
        for src, kind, n in plan:
            got = 0
            for u in links.get(src, []):
                key = u.split("#")[0].rstrip("/")
                if key in taken or got >= n:
                    continue
                taken.add(key)
                extra.append((kind, u))
                got += 1
        ex["subpages"] = {}
        for base, u in extra:
            if STOP.is_set():
                break
            if not _fetchable(u) or not allowed(u)[0]:
                continue
            # Named in the order they worked: the first menu that loads is "menu", then "menu2"...
            n = sum(1 for k in ex["subpages"] if k.rstrip("0123456789") == base)
            kind = base if n == 0 else f"{base}{n + 1}"
            f = polite_get(u)
            f.kind = kind
            res["pages"].append(f.as_dict())
            _keep(res, f)
            if f.body:
                sub = parse_page(f.body, f.ctype, f.final_url or u)
                ex["subpages"][kind] = {"url": f.final_url or u, "title": sub["title"], "jsonld": sub["jsonld"],
                                        "jsonld_all": sub["jsonld_all"], "images": sub["images"],
                                        "links": {k: v for k, v in sub["links"].items() if v and k in ("booking", "order", "menu_pdf", "menu", "social", "gift", "emails", "phones")},
                                        "og": sub["og"], "meta": sub["meta"], "since": sub["since"], "text": sub["text"][:PAGE_TEXT_CAP]}
                for pdf in sub["links"].get("menu_pdf", []):
                    if pdf not in links.get("menu_pdf", []):
                        links.setdefault("menu_pdf", []).append(pdf)
        # Menu PDFs: the files themselves (up to 2), kept in the raw store.
        ex["pdfs"] = []
        for u in list(dict.fromkeys(links.get("menu_pdf", [])))[:2]:
            if STOP.is_set() or not _fetchable(u) or not allowed(u)[0]:
                continue
            f = polite_get(u, binary=True)
            f.kind = "menu_pdf"
            res["pages"].append(f.as_dict())
            _keep(res, f)
            ex["pdfs"].append({"url": f.final_url or u, "status": f.status, "bytes": len(f.body), "content_type": f.ctype})
        # The cover (Robert, Dec 3: good, clean photos of the room, the food and the drink): the best
        # photos.py picks (room, else food), then the share image, schema.org image and first images
        # if they pass its checks (og:image is often the logo). At most 3 tries, one stored.
        vname = names[0] if names else ""
        best = pick(site_pages(ex, home.final_url or url), vname)
        picked = {p["src"]: p["role"] for p in ([best["cover"]] if best["cover"] else []) + best["strip"][:2]}
        cands = list(picked)
        cands += [im["src"] for im in ex.get("images", []) if im.get("from")]
        ldimg = ex.get("jsonld", {}).get("image")
        if isinstance(ldimg, list) and ldimg:
            ldimg = ldimg[0]
        if isinstance(ldimg, dict):
            ldimg = ldimg.get("url") or ldimg.get("contentUrl")
        if isinstance(ldimg, str):
            cands.append(urllib.parse.urljoin(home.final_url or url, ldimg))
        cands += [im["src"] for im in ex.get("images", []) if not im.get("from")][:3]
        tries = 0
        for u in dict.fromkeys(cands):
            if STOP.is_set() or tries >= 3:
                break
            if not _fetchable(u) or not allowed(u)[0] or (u not in picked and judge({"src": u}, "home", vname)["reject"]):
                continue
            tries += 1
            f = polite_get(u, binary=True)
            f.kind = "cover"
            res["pages"].append(f.as_dict())
            if f.body and f.ctype.startswith("image/") and len(f.body) > 8_000:  # not an icon
                size = image_size(f.body)
                if size and (min(size) < 500 or not 0.42 <= size[0] / max(size[1], 1) <= 2.4):
                    continue  # a thumbnail or a banner: try the next
                _keep(res, f)
                ex["cover"] = {"url": f.final_url or u, "bytes": len(f.body), "content_type": f.ctype,
                               "size": list(size) if size else None,
                               "role": picked.get(u)}
                break
    res["extract"] = ex
    return res


# ---------------------------------------------------------------------------------------------- the stage

def pick_places(db, args) -> list[tuple[str, str, str, int, str]]:
    if args.ids:
        ids = args.ids.split(",")
        rows = db.execute(f"select id, name, website, tier, category from places where id in ({','.join('?' * len(ids))})", ids).fetchall()
        return rows
    tiers = [args.tier] if args.tier else [3, 2]
    rows = []
    for t in tiers:
        rows += db.execute("select id, name, website, tier, category from places where tier=? and website is not null "
                           "order by category, id", (t,)).fetchall()
    if args.sample:
        rnd = random.Random(42)
        by: dict[str, list] = {}
        for r in rows:
            if r[3] == 3:
                by.setdefault(r[4], []).append(r)
        for v in by.values():
            rnd.shuffle(v)
        # Spread across categories: proportional, with a floor of ~8% of the sample per category.
        total = sum(len(v) for v in by.values())
        quota = {c: max(int(args.sample * 0.08), round(args.sample * len(v) / total)) for c, v in by.items()}
        famous = {"Katz's Delicatessen", "Russ & Daughters Cafe", "Lucali", "Veselka", "The Metropolitan Museum of Art",
                  "Prospect Park", "Smalls Jazz Club"}
        picked = [r for r in rows if r[1] in famous and r[3] == 3]
        for c, v in by.items():
            picked += v[: quota[c]]
        rows = list({r[0]: r for r in picked}.values())[: args.sample + len(famous)]
    if args.limit:
        rows = rows[: args.limit]
    return rows


def run(args) -> None:
    global TIMEOUT
    db = connect()
    workers = max(1, min(args.workers or 16, MAX_WORKERS))
    retry = bool(getattr(args, "retry_unread", False))
    if getattr(args, "timeout", None):  # slow sites get longer on a retry (Dec 8: 25 s for the timeouts)
        TIMEOUT = max(1.0, float(args.timeout))
    with Run(db, "web", {"tier": args.tier, "limit": args.limit, "sample": args.sample, "workers": workers,
                         "refresh_days": args.refresh_days, "retry_unread": retry, "timeout": TIMEOUT}) as run_:
        rows = pick_places(db, args)
        sites: dict[str, list] = {}
        db.execute("begin immediate")
        for pid, name, website, tier, cat in rows:
            u = normalize(website)
            if u:
                sites.setdefault(u, []).append((pid, name))
                db.execute("insert or replace into web_place values (?,?)", (pid, u))
        db.execute("commit")
        done = done_keys(db, "web", args.refresh_days)
        # Sites read under the thinner Dec 2 rules (3 pages, 8 KB) that worked get read again in full.
        thin = {u for (u,) in db.execute(
            "select url from web_sites where site_status in ('ok','empty','redirected') "
            "and coalesce(json_extract(extract, '$.v'), 1) < ?", (CAPTURE,))}
        # Before Dec 3 a 429 was saved as "blocked" and counted as done; it only meant "slow down".
        thin |= {u for (u,) in db.execute("select url from web_sites where site_status='blocked' and status=429")}
        todo = [(u, ps) for u, ps in sites.items() if u not in done] + [(u, ps) for u, ps in sites.items() if u in done and u in thin]
        if retry:
            # Only the sites the last run couldn't read, once more, whatever fetch_log says. Same rules:
            # robots.txt asked again, the same user agent, one request at a time per host. A refusal
            # stands: a site that still refuses is saved as refused again.
            # With --refresh-days, a site already retried within that time is left alone.
            unread = {u for (u,) in db.execute(f"select url from web_sites where site_status in ({','.join('?' * len(UNREAD))})", UNREAD)}
            if args.refresh_days is not None:
                cut = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - args.refresh_days * 86400))
                unread -= {u for (u,) in db.execute("select url from web_sites where fetched_at >= ?", (cut,))}
            todo = [(u, ps) for u, ps in sites.items() if u in unread]
        log(f"[web] {len(rows)} places, {len(sites)} distinct sites, {len(todo)} to fetch ({len(thin & set(sites))} to read again in full or after a 429), {workers} workers, raw store {RAW_DB}")
        prog = Progress("web", len(todo), every=30)
        inflight: dict = {}
        # Schedule around the gates: one site per host in flight (243 nycgovparks.org pages on Dec 8
        # otherwise took every worker, all queued on that host's one-at-a-time gate), and no more
        # sites per shared hosting /24 than its Valve lets through (117 Vercel sites held the rest
        # behind a valve of 1). Hosts are resolved up front so the ranges are known.
        with ThreadPoolExecutor(32) as pool:
            list(pool.map(platform_of, {host_of(u) for u, _ in todo}))
        pending = list(todo)
        busy_h: dict[str, int] = defaultdict(int)
        busy_r: dict[str, int] = defaultdict(int)
        last_valves = time.time()
        with ThreadPoolExecutor(workers) as ex:
            def free(u: str) -> bool:
                h = host_of(u)
                if busy_h[h]:
                    return False
                r = _ip_key.get(h)
                v = GATE.valve(r)
                return not (v and v.limit is not None and busy_r[r] >= v.limit)

            def fill():
                nonlocal pending
                keep = []
                for i, (u, ps) in enumerate(pending):
                    if len(inflight) >= workers or STOP.is_set():
                        keep.extend(pending[i:])
                        break
                    if not free(u):
                        keep.append((u, ps))
                        continue
                    h = host_of(u)
                    busy_h[h] += 1
                    busy_r[_ip_key.get(h)] += 1
                    inflight[ex.submit(fetch_site, u, [n for _, n in ps])] = u
                pending = keep
            fill()
            while inflight:
                finished, _ = wait(list(inflight), timeout=1.0, return_when=FIRST_COMPLETED)
                for fut in finished:
                    u = inflight.pop(fut)
                    busy_h[host_of(u)] -= 1
                    busy_r[_ip_key.get(host_of(u))] -= 1
                    try:
                        r = fut.result()
                    except Exception as e:  # noqa: BLE001
                        r = {"url": u, "site_status": "error", "error": repr(e)[:300], "pages": [], "extract": {}, "text": ""}
                    if r.get("site_status") == "stopped":
                        continue
                    save(db, r)
                    prog.tick(**{r.get("site_status") or "none": 1})
                    if time.time() - last_valves >= 300:  # which shared hosts are throttled: (limit, in flight)
                        last_valves = time.time()
                        if GATE.valves():
                            log(f"[web] throttled ranges {GATE.valves()}")
                fill()
        prog.report(final=True)
        run_.note = jdump(prog.extra)


RAW_DB = Path(os.environ.get("PINKY_RAW_DB") or (Path.home() / "pinky-enrich" / "raw.sqlite"))
_raw = None


def raw_db():
    """Every fetched page, PDF and cover image, zlib-compressed. Outside OneDrive: it gets big."""
    global _raw
    if _raw is None:
        RAW_DB.parent.mkdir(parents=True, exist_ok=True)
        _raw = sqlite3.connect(RAW_DB, isolation_level=None)
        _raw.execute("pragma journal_mode=wal")
        _raw.execute("pragma synchronous=normal")  # no fsync per site; WAL keeps it consistent
        _raw.execute("create table if not exists raw (url text primary key, site text, kind text, status int, "
                     "content_type text, bytes int, fetched_at text, body blob)")
        _raw.execute("create index if not exists raw_site on raw(site)")
    return _raw


def save(db, r: dict) -> None:
    raws = r.pop("raw", [])
    if raws:
        rd = raw_db()
        rd.execute("begin")
        for u, kind, status, ctype, size, packed in raws:
            rd.execute("insert or replace into raw values (?,?,?,?,?,?,?,?)",
                       (u, r["url"], kind, status, ctype, size, now_iso(), packed))
        rd.execute("commit")
    st = r.get("site_status")
    status = "error" if st in ("error", "timeout", "rate_limited") else "ok"  # these are retried on the next run
    db.execute("begin immediate")
    db.execute("insert or replace into web_sites values (?,?,?,?,?,?,?,?,?,?)", (
        r["url"], r.get("final_url"), r.get("status"), r.get("content_type"), st, r.get("error"),
        jdump(r.get("pages", [])), jdump(r.get("extract", {})), r.get("text", ""), now_iso()))
    mark(db, "web", r["url"], status, r.get("error"))
    db.execute("commit")
