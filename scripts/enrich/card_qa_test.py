"""card_qa: python -m unittest card_qa_test (from scripts/enrich). Each rule the card-qa agent adds
gets a case here, with the real place it came from."""

import unittest

from card_qa import build_card, clean_url, hours_problem, img_key, low_info, phone_problem, text_problem
from core import fold

EMPTY = {"image_hosts": {}, "text_hosts": {}, "phone_spots": {}}
WEEK = {d: [["11:00", "23:00"]] for d in ("mon", "tue", "wed", "thu", "fri", "sat", "sun")}


def summ(**kw):
    s = {"place_id": "p1", "name": "Via Carota", "category": "food", "kind": "restaurant", "sources": {},
         "website_trust": {"ok": True, "chain": False}, "website": "https://www.viacarota.com/"}
    s.update(kw)
    return s


def img(n, host="viacarota.com"):
    return {"url": f"https://{host}/img/dish-{n}.jpg", "role": "food", "credit": host}


class Text(unittest.TestCase):
    def test_good_quote(self):
        t = "Via Carota is the West Village gastroteca where Jody Williams and Rita Sodi cook deeply appealing Italian food."
        self.assertIsNone(text_problem(t))
        self.assertFalse(low_info(t, "Via Carota", "food"))

    def test_broken_text(self):
        self.assertEqual(text_problem("CafÃ© classics since 1990."), "broken characters (mojibake or a leftover entity)")
        self.assertEqual(text_problem("Fresh pasta &amp; wine every night."), "broken characters (mojibake or a leftover entity)")
        self.assertEqual(text_problem("<p>Fresh pasta every night.</p>"), "markup left in the text")
        self.assertEqual(text_problem("BEST PIZZA IN QUEENS SINCE 1985"), "shouting (mostly capitals)")
        self.assertEqual(text_problem("and our pasta is made fresh daily."), "starts mid-sentence")
        self.assertEqual(text_problem("Lorem ipsum dolor sit amet."), "website template text")

    def test_dec3_false_alarms_stay(self):
        # each of these was removed by the first full run and shouldn't have been
        self.assertIsNone(text_problem("moonbowls is a new approach to Korean cuisine.", "Moonbowls"))
        self.assertIsNone(text_problem("At Perry St., Cedric Vongerichten helms the kitchen.", "Perry St"))
        self.assertIsNone(text_problem("Lee Lee's Baked Goods makes rugelach by hand.", "Harlem Baked Good"))
        self.assertIsNone(text_problem("Sunhats, beanies and pom pom hats.", "Hat Attack"))
        self.assertIsNone(text_problem("Belgian Shoes™️ has made loafers since 1955.", "Belgian Shoes"))
        self.assertEqual(text_problem("Questions about one of our our properties?"), "a repeated word")
        self.assertEqual(text_problem("Welcome to El Rodeo!. We cook."), "doubled punctuation or spaces")
        self.assertEqual(text_problem("Five stars ★★★★★ every time."), "emoji")

    def test_low_info(self):
        self.assertTrue(low_info("Joe's Pizza is a pizza restaurant in New York.", "Joe's Pizza", "food"))
        self.assertTrue(low_info("Welcome to Golden Wok, serving delicious authentic food in Brooklyn.", "Golden Wok", "food"))


class Fields(unittest.TestCase):
    def test_phone(self):
        self.assertIsNone(phone_problem("2122551962", False))
        self.assertIsNone(phone_problem("9737465555", False))  # Montclair Art Museum is in New Jersey
        self.assertEqual(phone_problem("2120551234", False), "not a real number")
        self.assertEqual(phone_problem("2025550176", False), "not a real number")
        self.assertEqual(phone_problem("8005551234", False), "a toll-free number for a single place")
        self.assertIsNone(phone_problem("8005551234", True))

    def test_hours(self):
        self.assertIsNone(hours_problem(WEEK, "web:jsonld"))
        self.assertIsNone(hours_problem({**WEEK, "fri": [["17:00", "04:00"]]}, "osm"))
        h24 = {d: [["00:00", "24:00"]] for d in WEEK}
        self.assertIsNotNone(hours_problem(h24, "web:jsonld"))
        self.assertIsNone(hours_problem(h24, "osm"))
        self.assertEqual(hours_problem({**WEEK, "mon": [["09:00", "09:15"]]}, "osm"), "an opening under 45 minutes")
        self.assertIsNone(hours_problem({**WEEK, "sat": [["00:00", "23:59"]]}, "osm"))  # Veselka's Saturday
        self.assertIsNone(hours_problem({**WEEK, "sat": [["06:00", "04:00"]]}, "osm"))  # a diner
        self.assertIsNotNone(hours_problem({**WEEK, "sat": [["11:00", "10:00"]]}, "web:jsonld"))  # Woks
        self.assertIsNotNone(hours_problem({**WEEK, "mon": [["23:00", "22:00"]]}, "web:jsonld"))  # Red Rooster
        self.assertIsNone(hours_problem({**WEEK, "sun": [["00:00", "22:15"]]}, "osm"))  # Katz's after Saturday night
        self.assertIsNone(hours_problem({**WEEK, "mon": [["05:30", "04:00"]]}, "osm"))  # City Diner

    def test_zero_width_space_tidied(self):
        q = {"text": "​ My Sardi’s Story is a place to celebrate the memories made at Sardi’s since 1927.", "credit": "x"}
        c = build_card(summ(name="Sardi's", quote=q), EMPTY)
        self.assertTrue(c["quote"]["text"].startswith("My Sardi"))

    def test_img_key(self):
        self.assertNotEqual(img_key("https://a.com/images/logo/logo.png"), img_key("https://b.com/logo.png"))
        self.assertEqual(img_key("https://a.com/wp/dish-300x200.jpg?v=2"), img_key("https://www.a.com/wp/dish.jpg"))
        self.assertNotEqual(img_key("https://img1.wsimg.com/isteam/ip/x/3-0ffe316.png/:/rs=w:600"),
                            img_key("https://img1.wsimg.com/isteam/ip/x/2-8504c24.png/:/rs=w:600"))

    def test_clean_url(self):
        self.assertEqual(clean_url("https://www.rentacenter.com/en-us?utm_source=rac_facebook&utm_medium=scl&x=1#top"),
                         "https://www.rentacenter.com/en-us?x=1")
        self.assertIsNone(clean_url("javascript:void(0)"))


class Cards(unittest.TestCase):
    def test_strip_needs_three(self):
        c = build_card(summ(photo_strip=[img(1), img(2)]), EMPTY)
        self.assertNotIn("photos", c)
        c = build_card(summ(photo_strip=[img(1), img(2), img(3)]), EMPTY)
        self.assertEqual(len(c["photos"]), 3)

    def test_cover_not_repeated_and_shared_images_out(self):
        c = build_card(summ(cover=img(1), photo_strip=[img(1), img(2), img(3), img(4)]), EMPTY)
        self.assertEqual([p["url"][-10:] for p in c["photos"]], ["dish-2.jpg", "dish-3.jpg", "dish-4.jpg"])
        c = build_card(summ(cover=img(9)), {**EMPTY, "image_hosts": {img_key(img(9)["url"]): 5}})
        self.assertNotIn("cover", c)

    def test_chain_food_photos_stay(self):
        # BonChon's branch sites share the brand's food photos: in play (Robert, Dec 3)
        from card_qa import shared_counts
        cdn = "bonchon-brand.transforms.svdcdn.com"
        rows = [summ(place_id=f"b{i}", name="BonChon Chicken", website=f"https://{b}.bonchon.com/",
                     cover={"url": f"https://{cdn}/production/Menu/fried-chicken-hero.png", "role": "food"},
                     photo_strip=[img(n, cdn) for n in (1, 2, 3)])
                for i, b in enumerate(("baysideny", "flushing", "astoria", "midtown"))]
        ctx = shared_counts(rows)
        c = build_card(rows[0], ctx)
        self.assertIn("cover", c)
        self.assertEqual(len(c["photos"]), 3)
        # one place's photo on its duplicate rows (Juliana's) or a park's on nps.gov stays too
        room = {"url": f"https://{cdn}/production/Locations/dining-room.jpg", "role": "room"}
        rows = [dict(r, cover=room) for r in rows]
        self.assertIn("cover", build_card(rows[0], shared_counts(rows)))
        # one image on 3 unrelated businesses' sites is stock
        stock = {"url": "https://cdn.domainmarket.com/dm-com/avatar/x/tatiana-rice.png", "role": "food"}
        rows = [summ(place_id=f"s{i}", website=f"https://{d}/", cover=stock) for i, d in enumerate(("a.com", "b.com", "c.com"))]
        self.assertNotIn("cover", build_card(rows[0], shared_counts(rows)))

    def test_http_and_svg_images_out(self):
        c = build_card(summ(cover={"url": "http://x.com/a.jpg", "role": "room"}), EMPTY)
        self.assertNotIn("cover", c)
        c = build_card(summ(cover={"url": "https://x.com/logo.svg", "role": "logo_badge"}), EMPTY)
        self.assertNotIn("cover", c)

    def test_menu_that_is_the_home_page(self):
        c = build_card(summ(menu_url="https://www.viacarota.com/"), EMPTY)
        self.assertNotIn("menu", c)
        c = build_card(summ(menu_url="https://www.viacarota.com/menu"), EMPTY)
        self.assertEqual(c["menu"], "https://www.viacarota.com/menu")

    def test_booking_id_only(self):
        c = build_card(summ(booking_url={"url": None, "provider": "resy", "id": "123"}), EMPTY)
        self.assertNotIn("booking", c)

    def test_instagram_only_from_site_or_directory(self):
        c = build_card(summ(instagram="viacarota", sources={"instagram": "guess"}), EMPTY)
        self.assertNotIn("instagram", c)
        c = build_card(summ(instagram="https://www.instagram.com/viacarota/", sources={"instagram": "web"}), EMPTY)
        self.assertEqual(c["instagram"], "viacarota")

    def test_good_to_know_and_small_print(self):
        facts = [{"text": "Beer, wine and spirits", "source": "sla"},
                 {"text": "Tables outside on the sidewalk", "source": "dining_out"},
                 {"text": "Health inspection: A · October 2025", "source": "dohmh", "small_print": True,
                  "grade": "A", "month": "2025-10", "credit": "NYC Health"}]
        c = build_card(summ(facts=facts), EMPTY)
        self.assertEqual([f["text"] for f in c["good_to_know"]], ["Beer, wine and spirits", "Tables outside on the sidewalk"])
        self.assertEqual(c["small_print"]["health"]["grade"], "A")
        self.assertEqual(c["small_print"]["sources"], ["NY State Liquor Authority", "Dining Out NYC", "NYC Health"])

    def test_instagram_from_wikidata(self):
        c = build_card(summ(name="El Museo del Barrio", instagram="elmuseo", sources={"instagram": "wikidata"}), EMPTY)
        self.assertEqual(c["instagram"], "elmuseo")

    def test_menu_page_and_ordering_site(self):
        c = build_card(summ(website="https://pinkfrogcafe.com/", menu_url="https://pinkfrogcafe.com/?page_id=11116"), EMPTY)
        self.assertIn("menu", c)
        c = build_card(summ(website="https://penang.com/", menu_url="https://penang.fronteats.com/"), EMPTY)
        self.assertIn("menu", c)

    def test_facts_long_and_modern(self):
        old = "In a 1901 building in the Gansevoort Market Historic District, designed by Trowbridge & Livingston"
        new = "In a building from around 2007 in the South Village Historic District"
        c = build_card(summ(facts=[{"text": old, "source": "lpc"}, {"text": new, "source": "lpc"}]), EMPTY)
        self.assertEqual([f["text"] for f in c["good_to_know"]], [old])

    def test_quote_shared_or_seo(self):
        q = {"text": "Classic American comfort food and late-night drinks in the heart of Greenwich Village.", "credit": "x"}
        self.assertIn("quote", build_card(summ(quote=q), EMPTY))
        ctx = {**EMPTY, "text_hosts": {fold(q["text"]): 4}}
        self.assertNotIn("quote", build_card(summ(quote=q), ctx))
        seo = {"text": "The best pizza in Brooklyn, voted number one by our happy customers every year.", "credit": "x"}
        self.assertNotIn("quote", build_card(summ(quote=seo), EMPTY))


if __name__ == "__main__":
    unittest.main()
