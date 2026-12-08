"""summarize: python -m unittest summarize_test (from scripts/enrich). No network."""
import unittest

from summarize import directory_site, site_named


class DirectorySite(unittest.TestCase):
    """Robert (Dec 8): a site we couldn't read probably works for a person, so the card links to it."""

    def test_an_unread_site_is_linked(self):
        for st in ("blocked", "robots_disallowed", "robots_5xx", "rate_limited", "timeout", "error", "server_error"):
            self.assertEqual(directory_site({"url": "http://www.lartusi.com/", "site_status": st}), "http://www.lartusi.com/", st)

    def test_never_a_platform(self):
        for u in ("https://www.yelp.com/biz/lartusi-new-york", "https://www.facebook.com/lartusi", "https://instagram.com/lartusi",
                  "https://www.google.com/maps/place/x", "https://www.doordash.com/store/x", "https://www.grubhub.com/x",
                  "https://www.seamless.com/x", "https://www.ubereats.com/x", "https://www.opentable.com/r/x",
                  "https://resy.com/cities/ny/x", "https://www.exploretock.com/x", "https://www.menupages.com/x"):
            self.assertIsNone(directory_site({"url": u, "site_status": "blocked"}), u)

    def test_never_dead_parked_or_already_judged(self):
        for st in ("dead", "parked", "isp_blocked", "broken_link", "redirected", "platform", "ok", "empty"):
            self.assertIsNone(directory_site({"url": "http://www.lartusi.com/", "site_status": st}), st)
        # another directory link to the same host was dead or parked
        self.assertIsNone(directory_site({"url": "http://www.lartusi.com/", "site_status": "timeout", "bad_host": True}))
        self.assertIsNone(directory_site({"url": "https://www.hugedomains.com/domain_profile.cfm?d=x", "site_status": "blocked"}))


    def test_never_a_listing_marketplace_or_news_page(self):
        for u in ("http://businessfinder.nj.com/x/Lartusi", "https://www.etsy.com/shop/lartusi", "https://lartusi.etsy.com/",
                  "https://www.groupon.com/deals/lartusi", "https://t.co/abc", "https://bit.ly/abc", "https://qrco.de/abc",
                  "https://www.whitepages.com/business/x", "http://lartusi.usdirectory.com/", "https://order.online/store/x",
                  "https://themenustar1.com/webspace/menus.php?code=lartusi.com", "https://www.silive.com/dining/x.html",
                  "https://prospectheights.patch.com/x", "http://www.clubplanet.com/Venues/1/New-York/Lartusi",
                  "https://jane.avonrepresentative.com/", "https://x.394.landingpagesprod.yextengtest.com/", "https://wordpress.com/x",
                  "http://bar-search.com/", "http://lartusi.food-places.com/", "http://lartusi.bzlnk.com/",
                  "http://everyrestaurantinthecity.com/lartusi-r-1.html", "http://www.momentfeed.com/"):
            self.assertIsNone(directory_site({"url": u, "site_status": "robots_disallowed"}), u)
        # a venue's own site on a builder or a chain's own domain stays linked
        for u in ("https://lartusi.wordpress.com/", "https://lartusi.godaddysites.com/", "https://order.charleys.com/menu/x",
                  "https://www.nycgovparks.org/parks/x", "https://broadwaydirect.com/theatre/x/", "https://www.alumniofny.com/"):
            self.assertEqual(directory_site({"url": u, "site_status": "robots_disallowed"}), u, u)


if __name__ == "__main__":
    unittest.main()


class SiteNamed(unittest.TestCase):
    """Robert (Dec 8): a directory's link is the Website only if the domain carries the place's name."""

    def test_another_business_drops(self):
        for name, url in [("J.F. Kennedy Fried Chicken & Pizza", "http://www.kfc.com/"),
                          ("Saint Nicholas Furniture", "https://www.nycgovparks.org/parks/st-nicholas"),
                          ("Tompkins Park", "https://www.nycgovparks.org/parks/tompkins-park"),
                          ("Wines & Spirits of Howard Beach", "http://www.learningexpress.com/"),
                          ("Monk's Cafe", "http://www.tomsrestaurant.net/"),
                          ("Pilys Fashion", "http://pilisfashion.ws/")]:
            self.assertFalse(site_named(name, url), (name, url))

    def test_its_own_name_keeps(self):
        for name, url in [("KFC", "https://www.kfc.com/"),
                          ("American Museum of Natural History", "http://amnh.org/"),
                          ("Pink Metal", "https://pinkmetalbk.com/"),
                          ("Jimmy's Pizzeria", "http://jimmyspizzeriabronx.com/"),
                          ("Kennedys fried chicken", "http://kennedyfriedchicken.com/"),
                          ("The Ophelia Theater", "https://opheliatheatre.com/"),
                          ("DivaNY", "http://www.divany.com/"),
                          ("Mike Hall Studio", "https://mikehallstudio.wordpress.com/"),
                          ("Samuel", "https://samuel-jewels.com/"),
                          ("Danny & Nicole", "http://www.dannyandnicole.com/")]:
            self.assertTrue(site_named(name, url), (name, url))
