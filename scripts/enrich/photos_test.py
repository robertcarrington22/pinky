"""python -m unittest photos_test (from scripts/enrich). Cases are real file names from Via Carota and Nalata Nalata."""

import struct
import unittest

from photos import caption_of_name, image_size, judge, pick

SQ = "https://images.squarespace-cdn.com/content/v1/609dae90c469194aa5b1f0a9/1620946666207-XJKJ8S3D0OSYPJNIIAJN/"


def j(name, alt="", **kw):
    return judge({"src": SQ + name, "alt": alt, **kw}, "home", "Via Carota")


class Captions(unittest.TestCase):
    def test_styled_names(self):
        self.assertEqual(caption_of_name("7_A_FriedArtichokes_v9-183"), ("Fried artichokes", True))
        self.assertEqual(caption_of_name("1_40_A_SoupAuPistou_v1-493"), ("Soup au pistou", True))
        self.assertEqual(caption_of_name("1_9_AFWAC_Cheese_Glossary_v3-335"), ("Cheese glossary", True))
        self.assertEqual(caption_of_name("36_I_Rooster&Duck_v7-071"), ("Rooster and duck", True))

    def test_plain_names(self):
        self.assertEqual(caption_of_name("IMG_2418"), (None, False))
        self.assertEqual(caption_of_name("Nalata_About_Us_Featured")[1], False)
        self.assertEqual(caption_of_name("SUS_Nalata_Titanium_Dining_Banner_Web_3-2048x1058")[0], "Sus nalata titanium dining")


class Rejects(unittest.TestCase):
    def test_not_photos(self):
        self.assertEqual(j("VC_Logo.png", "Via Carota")["reject"], "logo")
        self.assertEqual(j("VC+MENU+11-01-2026+_Artboard+1+copy+5.jpg")["reject"], "menu")
        self.assertEqual(j("Screenshot+2026-01-29+at+16.47.16.png", w="392", h="94")["reject"], "screenshot")
        self.assertEqual(j("viacarota_jamesbeard_2019.png", w="1200", h="400")["reject"], "award")
        self.assertEqual(j("via%2Bcarota%2Blogo.jpeg", w="100", h="95")["reject"], "logo")
        self.assertEqual(j("Hender-Scheme-Artek_Final-Gif.gif")["reject"], "gif graphic")

    def test_size_and_shape(self):
        self.assertTrue(j("dish.jpg", "pasta", w="300", h="300")["reject"].startswith("small"))
        self.assertTrue(j("strip-3000x500.jpg", "pasta")["reject"].startswith("aspect"))
        self.assertIsNone(j("dish-2048x1365.jpg", "pasta")["reject"])

    def test_people(self):
        self.assertEqual(j("chef-portrait.jpg", "Our chef in the kitchen")["role"], "people")
        self.assertIsNotNone(j("x.jpg", "Meet the team")["reject"])


class Roles(unittest.TestCase):
    def test_file_name_beats_wrong_alt(self):
        bar = j("35_EP_Barware_v3-047.jpg", "food prep platter")
        self.assertEqual((bar["role"], bar["caption"]), ("drink", "Barware"))
        art = j("7_A_FriedArtichokes_v9-183.jpg", "Italian Food in NYC")
        self.assertEqual((art["role"], art["caption"], art["caption_from"]), ("food", "Fried artichokes", "filename"))

    def test_snaps_rank_below_styled(self):
        snap = j("1415372285.797908.IMG_8597.JPG", "iced tea with lemon")
        styled = j("64_D_IceCream_v4-103.jpg", "strawberries and ice cream")
        self.assertTrue(snap["snap"])
        self.assertEqual(snap["role"], "drink")
        self.assertGreater(styled["score"], snap["score"])

    def test_room(self):
        self.assertEqual(j("IMG_1100.jpg", "Our dining room at night")["role"], "room")
        # The page alone says nothing: about and events pages are mostly people and logos.
        self.assertEqual(judge({"src": SQ + "DSC_0042.jpg", "alt": ""}, "private")["role"], "other")
        self.assertEqual(j("x.jpg", "Interior, shelves with drinks and merchandise")["role"], "room")

    def test_more_rejects(self):
        self.assertEqual(j("logoooo.png")["reject"], "logo")
        self.assertEqual(j("BlueRibbon-logo3.jpg")["reject"], "logo")
        self.assertEqual(j("YTfooter.png", "Follow us on YouTube")["reject"], "graphic")
        self.assertIsNotNone(j("abc=w80-h80-c-rp-mo-br100", "Dan Philip profile picture")["reject"])
        self.assertEqual(j("abc.jpg", "Dan Philip profile picture")["role"], "people")
        self.assertTrue(judge({"src": "https://static.wixstatic.com/media/x~mv2.jpg/v1/fill/w_300,h_200,al_c/x.jpg",
                               "alt": "pasta"})["reject"].startswith("small"))
        self.assertEqual(j("hero.jpg", "pasta", w="2000", h="500")["reject"], "aspect (banner or strip)")
        self.assertEqual(j("Mushroom_Toast.jpg")["role"], "food")  # "room" inside a word doesn't count

    def test_unknown(self):
        self.assertEqual(j("vh?format=2500w", w="3300", h="5100")["role"], "other")


class Pick(unittest.TestCase):
    def test_cover_and_strip(self):
        ims = [{"src": SQ + "VC_Logo.png", "alt": "", "from": "og:image"},
               {"src": SQ + "1_15_E_GrilledOysters_v4-134.jpg", "alt": "oyster shells"},
               {"src": SQ + "IMG_2418.JPG", "alt": "grilled chicken"},
               {"src": SQ + "35_EP_Barware_v3-047.jpg", "alt": "food prep platter"},
               {"src": SQ + "IMG_5000.JPG", "alt": "the dining room"}]
        r = pick([("home", "https://viacarota.com", ims)], "Via Carota")
        self.assertEqual(r["cover"]["role"], "room")
        self.assertEqual([p["caption"] for p in r["strip"]], ["Grilled oysters", "Barware", "grilled chicken"])
        self.assertEqual(r["rejected"], {"logo": 1})

    def test_food_cover_when_no_room_and_dedupe(self):
        a = {"src": SQ + "15_I_FavaShucking_v2-135.jpg", "alt": "fresh green beans"}
        b = {"src": SQ.replace("1620946666207-XJKJ8S3D0OSYPJNIIAJN", "other-id") + "15_I_FavaShucking_v2-135.jpg", "alt": "peas"}
        r = pick([("home", "u", [a]), ("about", "u/about", [b])])
        self.assertEqual(r["cover"]["caption"], "Fava shucking")
        self.assertEqual(r["strip"], [])
        self.assertEqual(len(r["photos"]), 1)


class Sizes(unittest.TestCase):
    def test_headers(self):
        png = b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + struct.pack(">II", 1200, 800)
        self.assertEqual(image_size(png), (1200, 800))
        jpg = b"\xff\xd8" + b"\xff\xe0" + struct.pack(">H", 4) + b"JF" + b"\xff\xc0" + struct.pack(">HBHH", 17, 8, 600, 900)
        self.assertEqual(image_size(jpg + b"\x00" * 16), (900, 600))
        self.assertIsNone(image_size(b"nope"))


if __name__ == "__main__":
    unittest.main()
