"""Tests for what the web stage may fetch (python -m unittest web_test). No network."""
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


if __name__ == "__main__":
    unittest.main()
