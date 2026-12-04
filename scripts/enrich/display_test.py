"""Tests for the card's display fields (python -m unittest display_test)."""
import unittest

import display
from card_qa import build_card

EMPTY = {"image_hosts": {}, "text_hosts": {}, "phone_spots": {}}


def summ(**kw):
    s = {"place_id": "p1", "name": "Via Carota", "category": "food", "kind": "restaurant",
         "website": "https://www.viacarota.com/", "sources": {}, "website_trust": {}}
    s.update(kw)
    return s


class Copy(unittest.TestCase):
    def test_clock(self):
        self.assertEqual([display.clock(t) for t in ("12:00", "00:00", "24:00", "23:00", "07:30")],
                         ["noon", "midnight", "midnight", "11 PM", "7:30 AM"])

    def test_hours_pattern(self):
        wk = {d: [["07:00", "02:00"]] for d in ("mon", "tue", "wed", "thu", "fri")}
        we = {d: [["08:00", "02:00"]] for d in ("sat", "sun")}
        self.assertEqual(display.hours_pattern({**wk, **we}), "Weekdays from 7 AM, weekends from 8 AM")
        daily = {d: [["12:00", "23:00"]] for d in display.DAYS}
        self.assertEqual(display.hours_pattern(daily), "Daily from noon")
        self.assertEqual(display.hours_pattern({**daily, "mon": []}), "From noon, closed Mondays")
        self.assertEqual(display.hours_pattern({d: [["00:00", "24:00"]] for d in display.DAYS}), "Open 24 hours")

    def test_landmark_architect(self):
        long = "In an 1897 building in the Greenwich Village Historic District, designed by Neville & Bagge"
        self.assertEqual(display.landmark_text(long), "In an 1897 building in the Greenwich Village Historic District")
        self.assertEqual(display.landmark_text("In an 1897 building, designed by Not determined"), "In an 1897 building")
        self.assertEqual(display.landmark_text("A landmark, designed by Cass Gilbert"), "A landmark, designed by Cass Gilbert")

    def test_calm_quote(self):
        # Swallow Cafe
        self.assertIsNone(display.calm_quote("Come along for delicious coffee and a great vibe!"))
        self.assertIsNone(display.calm_quote("Coffee since 2009. Come say hi!"))  # 18 characters left
        kept = "A neighborhood coffee bar on Graham Avenue since 2009."
        self.assertEqual(display.calm_quote(kept + " Come say hi! We love you."), kept)
        self.assertEqual(display.calm_quote("A quiet room."), "A quiet room.")

    def test_kind_line(self):
        self.assertEqual(display.kind_line({"cuisine": "middle_eastern"}, "West Village"), "Middle Eastern · West Village")
        self.assertEqual(display.kind_line({"kind": "beer_bar"}, None), "Beer bar")
        # Magnolia Bakery (Dec 4): the health department's lump reads as a form; the kind instead
        mag = {"cuisine": "Bakery Products/Desserts", "kind": "dessert"}
        self.assertEqual(display.kind_line(mag, "West Village"), "Dessert · West Village")
        self.assertEqual(display.kind_line({"cuisine": "Juice, Smoothies, Fruit Salads", "kind": "juice"}, None), "Juice")

    def test_catering_menu_last(self):
        urls = ["https://www.burgervillage.com/catering/", "https://www.burgervillage.com/menu/"]
        self.assertEqual(sorted(urls, key=display.menu_rank)[0], "https://www.burgervillage.com/menu/")

    def test_neighborhood(self):
        if not display._hoods():
            self.skipTest("app neighborhoods file not present")
        self.assertEqual(display.neighborhood(40.7337, -74.0063), "West Village")  # Via Carota
        self.assertIsNone(display.neighborhood(40.85, -73.97))  # Fort Lee, NJ


class Card(unittest.TestCase):
    def test_menu_split_and_best(self):
        # Tavern on Jane: four menus joined by ", "
        m = ("https://tavernonjane.com/menu/brunch, https://tavernonjane.com/menu/lunch, "
             "https://tavernonjane.com/menu/dinner, https://tavernonjane.com/menu/drinks")
        c = build_card(summ(website="https://tavernonjane.com/", menu_url=m), EMPTY)
        self.assertEqual(c["menu_url"], "https://tavernonjane.com/menu/dinner")
        self.assertEqual(c["menu_host"], "tavernonjane.com")
        self.assertEqual(len(c["menu_urls"]), 4)

    def test_order_that_is_a_reservation(self):
        # Dravida
        o = {"url": "https://www.doordash.com/reservations/dravida-123/", "provider": "doordash"}
        self.assertNotIn("order", build_card(summ(order_url=o), EMPTY))
        o = {"url": "https://www.toasttab.com/dravida/v3", "provider": "toast"}
        self.assertEqual(build_card(summ(order_url=o), EMPTY)["order"]["provider_name"], "Toast")

    def test_cover_kind_and_bare_credit(self):
        c = build_card(summ(cover={"url": "https://www.viacarota.com/a.jpg", "role": "room", "credit": "viacarota.com"}), EMPTY)
        self.assertEqual((c["cover"]["kind"], c["cover"]["credit"]), ("photo", "viacarota.com"))
        c = build_card(summ(cover={"url": "https://upload.wikimedia.org/x/Gramercy.jpg", "role": "commons",
                                   "credit": "Arnold Gatilao / Wikimedia Commons", "license": "CC BY 2.0"}), EMPTY)
        self.assertEqual(c["cover"]["credit"], "Arnold Gatilao, CC BY 2.0")
        c = build_card(summ(cover={"url": "https://upload.wikimedia.org/x/G.jpg", "role": "commons",
                                   "credit": "Jim.henderson / Wikimedia Commons, CC BY-SA 3.0", "license": "CC BY-SA 3.0"}), EMPTY)
        self.assertEqual(c["cover"]["credit"], "Jim.henderson, CC BY-SA 3.0")

    def test_ad_tracking_dropped(self):
        # Lilia's Resy link came with Google Ads parameters
        b = {"url": "https://resy.com/cities/new-york-ny/venues/lilia?gclsrc=aw.ds&gad_source=1&gbraid=0AAA", "provider": "resy"}
        self.assertEqual(build_card(summ(booking_url=b), EMPTY)["booking"]["url"], "https://resy.com/cities/new-york-ny/venues/lilia")

    def test_osm_fallback_hours(self):
        from hours import parse_osm
        # Lilia: the restaurant's evenings, with the café's hours only as a fallback
        h = parse_osm('Mo-Fr 17:30-23:00; Sa-Su 17:00-23:00 "restaurant"||Mo-Su 07:00-16:00 "cafe"')
        self.assertEqual((h["mon"], h["sun"]), ([["17:30", "23:00"]], [["17:00", "23:00"]]))
        self.assertEqual(parse_osm("Mo-Fr 09:00-17:00 || Sa 10:00-14:00")["sat"], [["10:00", "14:00"]])

    def test_order_and_web_sources(self):
        facts = [{"text": "Here since 1995", "source": "web:text"}, {"text": "Beer, wine and spirits", "source": "sla"},
                 {"text": "Mid-priced ($$)", "source": "web:jsonld"}]
        c = build_card(summ(website="https://tavernonjane.com/", phone="2126758778", facts=facts,
                            sources={"phone": "web:jsonld"}), EMPTY)
        self.assertEqual([g["text"] for g in c["good_to_know"]],
                         ["Beer, wine and spirits", "Here since 1995", "Mid-priced ($$)"])  # the app adds the phone row
        self.assertIn({"label": "year, price and phone", "source": "tavernonjane.com"}, c["small_print"])


if __name__ == "__main__":
    unittest.main()
