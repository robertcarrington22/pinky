"""Tests for what the web stage may fetch (python -m unittest web_test). No network."""
import time
import unittest
import urllib.error
import urllib.request

import web


class NeverFetch(unittest.TestCase):
    def follow(self, target):
        req = urllib.request.Request("http://www.moethebutcher.com/")
        return web._NoBadRedirect().redirect_request(req, None, 301, "Moved", {}, target)

    def test_redirect_to_a_platform_is_refused(self):
        # Seen in the Dec 3 retry pass: venue home pages that redirect to Facebook, Instagram, a Google
        # sign-in page, Google Maps
        for target in ("https://www.facebook.com/moethebutcher", "https://www.instagram.com/janoffs_stationery/",
                       "https://accounts.google.com/v3/signin/identifier?continue=x",
                       "https://www.google.com/maps/place/Duane+Park/", "https://resy.com/cities/new-york-ny/venues/x"):
            with self.assertRaises(urllib.error.HTTPError, msg=target) as e:
                self.follow(target)
            self.assertEqual(e.exception.geturl(), target)  # site_status() reads the target from here

    def test_redirect_on_the_venue_site_is_followed(self):
        self.assertIsNotNone(self.follow("https://moethebutcher.com/"))

    def test_platform_subpage_is_not_fetchable(self):
        self.assertFalse(web._fetchable("https://resy.com/cities/new-york-ny/venues/drunken-munkey"))
        self.assertFalse(web._fetchable("https://www.google.com/search?q=KidSuper"))
        self.assertTrue(web._fetchable("https://drunkenmunkey.com/contact"))

    def test_a_platform_redirect_is_filed_as_one(self):
        f = web.Fetch("http://www.moethebutcher.com/")
        f.status, f.final_url, f.error = 301, "https://www.facebook.com/moethebutcher", "http 301"
        self.assertEqual(web.site_status(f, None, "moethebutcher.com", ["Moe the Butcher"]), "redirected_platform")


class RetryAfter(unittest.TestCase):
    def test_a_long_retry_after_is_waited_out_next_run(self):
        host = "slow.example"
        web._ip_key[host] = None  # no DNS lookup in a test
        calls = []

        def told_to_wait(url, lax=False, binary=False):
            f = web.Fetch(url)
            f.status, f.error, f.retry_after = 429, "http 429", 3600.0
            calls.append(url)
            return f
        real, web._raw_get = web._raw_get, told_to_wait
        try:
            f = web.polite_get(f"https://{host}/")
        finally:
            web._raw_get = real
        self.assertEqual((len(calls), f.status), (1, 429))  # no second try an hour early
        self.assertGreater(web.GATE._until[host], time.time() + 3500)  # nothing to it before then

    def test_a_bot_check_429_is_a_refusal_not_slow_down(self):
        host = "pekinggarden.example"
        web._ip_key[host] = None
        calls = []

        def checkpoint(url, lax=False, binary=False):
            f = web.Fetch(url)
            f.status, f.error, f.challenge = 429, "http 429 challenge", True
            calls.append(url)
            return f
        real, web._raw_get = web._raw_get, checkpoint
        try:
            f = web.polite_get(f"https://{host}/")
        finally:
            web._raw_get = real
        self.assertEqual(len(calls), 1)  # never asked again
        self.assertNotIn(host, web.GATE._until)
        self.assertEqual(web.site_status(f, None, host, ["Peking Garden"]), "blocked")

    def test_unread_covers_what_the_retry_reads_again(self):
        self.assertEqual(set(web.UNREAD), {"blocked", "robots_disallowed", "robots_5xx", "rate_limited", "timeout",
                                           "error", "server_error"})


if __name__ == "__main__":
    unittest.main()
