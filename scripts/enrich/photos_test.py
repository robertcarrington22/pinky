"""python -m unittest photos_test (from scripts/enrich). Cases are real file names from Via Carota and Nalata Nalata."""

import struct
import unittest

from photos import basename, caption_of_name, image_info, image_size, judge, logo_kind, pick, theme_color
from web import PageParser

SQ = "https://images.squarespace-cdn.com/content/v1/609dae90c469194aa5b1f0a9/1620946666207-XJKJ8S3D0OSYPJNIIAJN/"


def j(name, alt="", **kw):
    return judge({"src": SQ + name, "alt": alt, **kw}, "home", "Via Carota")


class Logos(unittest.TestCase):
    def test_logo_role_and_kind(self):
        art = j("ViaCarota_Logo_Rays_Cropped_01.jpg")
        self.assertEqual((art["role"], art["reject"], art["kind"]), ("logo", "logo", "art"))
        badge = j("VC_Logo.png", "Via Carota", w="300", h="234")
        self.assertEqual((badge["role"], badge["kind"]), ("logo", "badge"))
        self.assertEqual(j("wordmark.svg")["kind"], "badge")           # SVG is fine for a logo
        self.assertEqual(j("yelp-logo.png")["role"], "other")          # a platform's logo is not the venue's
        self.assertEqual(j("jamesbeard_logo.png")["role"], "other")

    def test_kinds(self):
        self.assertEqual(logo_kind("jpg", 1500, 1007), "art")
        self.assertEqual(logo_kind("jpg", 300, 234), "badge")
        self.assertEqual(logo_kind("png", 1500, 1000, alpha=False), "art")
        self.assertEqual(logo_kind("png", 1500, 1000, alpha=True), "badge")
        self.assertEqual(logo_kind("png"), "badge")
        self.assertEqual(logo_kind("jpg", 2400, 400), "badge")         # a strip-shaped wordmark

    def test_pick_keeps_logos_out_of_photos(self):
        ims = [{"src": SQ + "VC_Logo.png", "alt": "", "from": "og:image"},
               {"src": SQ + "ViaCarota_Logo_Rays_Cropped_01.jpg", "alt": ""},
               {"src": SQ + "doordash-logo.png", "alt": ""},
               {"src": SQ + "1_15_E_GrilledOysters_v4-134.jpg", "alt": "oyster shells"}]
        r = pick([("home", "https://viacarota.com", ims)], "Via Carota")
        self.assertEqual([(x["kind"], x["from_og"]) for x in r["logos"]], [("badge", True), ("art", False)])
        self.assertTrue(r["cover"]["src"].endswith("GrilledOysters_v4-134.jpg"))
        self.assertNotIn("logo", [p["role"] for p in r["strip"]])

    def test_theme_color(self):
        self.assertEqual(theme_color(b'<head><meta name="theme-color" content="#5a2d1a"></head>'), "#5a2d1a")
        self.assertEqual(theme_color(b"<meta content='#fff' name='theme-color'>"), "#fff")
        self.assertIsNone(theme_color(b'<meta name="theme-color" content="javascript:x">'))
        self.assertIsNone(theme_color(b"<html></html>"))


class Captions(unittest.TestCase):
    """Robert, Dec 3: "dont guess at picture descriptions". Only the venue's own label is a caption."""

    def test_no_guessed_captions(self):
        art = j("7_A_FriedArtichokes_v9-183.jpg", "Italian Food in NYC")
        self.assertEqual((art["caption"], art["caption_from"], art["label"]), (None, None, "Fried artichokes"))
        self.assertIsNone(j("x-2048x1365.jpg", "grilled chicken plate")["caption"])

    def test_figcaption(self):
        lab = j("7_A_FriedArtichokes_v9-183.jpg", "", figcaption="Carciofi fritti")
        self.assertEqual((lab["caption"], lab["caption_from"]), ("Carciofi fritti", "figcaption"))
        self.assertIsNone(j("7_A_FriedArtichokes_v9-183.jpg", "", figcaption="Photo by Jane Doe")["caption"])
        self.assertIsNone(j("7_A_FriedArtichokes_v9-183.jpg", "", figcaption="© 2026 Via Carota")["caption"])

    def test_parser_attaches_figcaption_to_one_photo(self):
        html = ('<figure><picture><source srcset="https://x.com/a-800x600.jpg 800w"><img src="https://x.com/a.jpg"></picture>'
                '<figcaption>Grilled <em>oysters</em></figcaption></figure>'
                '<figure class="gallery"><img src="https://x.com/b.jpg"><img src="https://x.com/c.jpg">'
                '<figcaption>Our summer</figcaption></figure>'
                '<figure><img src="https://x.com/d.jpg"><div class="image-caption"><p>Fava bean salad</p></div></figure>'
                '<img src="https://x.com/e.jpg"><p>Not a caption</p>')
        pp = PageParser()
        pp.feed(html)
        caps = {basename(i["src"])[0]: i.get("figcaption") for i in pp.images}
        self.assertEqual(caps, {"a-800x600": "Grilled oysters", "a": "Grilled oysters", "b": None, "c": None,
                                "d": "Fava bean salad", "e": None})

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
        art = j("7_A_FriedArtichokes_v9-183.jpg", "Italian Food in NYC")
        self.assertEqual((art["role"], art["reject"]), ("food", None))
        self.assertEqual(j("1_40_A_SoupAuPistou_v1-493.jpg", "bowls of stew")["role"], "food")

    def test_prep_ingredients_and_tools(self):
        """Robert, Dec 3: "bar materials is bad algo". Restaurants, bars, cafes: plated food, drinks, the room."""
        for name, alt in (("35_EP_Barware_v3-047.jpg", "food prep platter"), ("15_I_FavaShucking_v2-135.jpg", ""),
                          ("1_9_AFWAC_Cheese_Glossary_v3-335.jpg", ""), ("tinned-fish-tins.jpg", ""),
                          ("KitchenTools.jpg", ""), ("x.jpg", "a whole fish on ice")):
            self.assertEqual(j(name, alt)["reject"], "prep or ingredients", name)
        self.assertNotEqual(judge({"src": SQ + "KitchenTools.jpg", "alt": "knife set"}, shop=True)["reject"], "prep or ingredients")

    def test_food_must_name_a_dish(self):
        for name, alt in (("51_HBL_Pickles_v1-276.jpg", "pickled peppers"), ("2_39_I_Tomatoes_v2-477.jpg", "vegetables"),
                          ("62_D_ChocolateMousse_v3-631.jpg", "spoon"), ("29_AP_SalmonRillette_v1-043.jpg", "chopped up fish")):
            self.assertTrue(j(name, alt)["reject"].startswith("not a dish"), name)
        # The alt can name the method: "roasted tomatoes potatoes and sardines"
        self.assertIsNone(j("41_A_PotatoesAndAnchovies_v7-061.jpg", "roasted tomatoes potatoes and sardines")["reject"])
        self.assertIsNone(j("58_D_BroiledPeaches_v2-470.jpg", "")["reject"])

    def test_sample_misses(self):
        """From a random sample of eateries (Dec 3)."""
        puya = judge({"src": SQ + "PuyaTaco_About.jpg", "alt": ""}, "home", "Puya Tacos de Puebla")
        self.assertNotEqual(puya["role"], "food")                      # the venue's name is not a dish
        self.assertEqual(judge({"src": SQ + "margherita-pizza.jpg", "alt": ""}, "home", "Peppinos Pizza")["role"], "food")
        self.assertIsNotNone(j("blonde-girl-drinking-red-wine.jpg")["reject"])
        self.assertIsNotNone(j("overhead-table-hands-grabbing-food.jpg")["reject"])
        self.assertEqual(j("ChatGPT-Image-Mar-5-2026-at-03_50_26-PM@2x.png", "old man pouring coffee")["reject"], "ai image")
        self.assertEqual(j("1.jpg", "Dish 1")["role"], "other")         # a placeholder alt says nothing: left out
        self.assertTrue(j("905988022_17998737918061525_974902455988820231_n.jpg", "latte art")["snap"])
        ig = judge({"src": "https://scontent-sea5-1.cdninstagram.com/v/t51/9326_1865_5191_n.jpg", "alt": "pasta"})
        self.assertEqual(ig["reject"], "platform photo")
        maps = judge({"src": "https://lh3.googleusercontent.com/gps-cs-s/AB5caB=w1600-h1000", "alt": "pasta"})
        self.assertEqual(maps["reject"], "platform photo")
        self.assertIsNone(j("avocado-toast-2048x1365.jpg")["reject"])

    def test_phone_snaps_never_food_or_drink(self):
        snap = j("1415372285.797908.IMG_8597.JPG", "iced tea with lemon")
        self.assertTrue(snap["snap"])
        self.assertTrue(snap["reject"].startswith("phone snap"))
        self.assertTrue(j("photo+3.JPG", "coffee platter")["reject"].startswith("phone snap"))
        self.assertEqual(j("IMG_1100.jpg", "Our dining room at night")["reject"], None)  # the room is fine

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
        self.assertEqual([basename(p["src"])[0] for p in r["strip"]], ["1_15_E_GrilledOysters_v4-134"])
        self.assertEqual([p["caption"] for p in r["strip"]], [None])
        self.assertEqual(r["rejected"], {"logo": 1, "phone snap": 1, "prep or ingredients": 1})

    def test_food_cover_when_no_room_and_dedupe(self):
        a = {"src": SQ + "7_A_FriedArtichokes_v9-183.jpg", "alt": "fried artichokes"}
        b = {"src": SQ.replace("1620946666207-XJKJ8S3D0OSYPJNIIAJN", "other-id") + "7_A_FriedArtichokes_v9-183.jpg", "alt": "x"}
        r = pick([("home", "u", [a]), ("about", "u/about", [b])])
        self.assertTrue(r["cover"]["src"].endswith("FriedArtichokes_v9-183.jpg"))
        self.assertEqual(r["strip"], [])
        self.assertEqual(len(r["photos"]), 1)

    def test_via_carota_as_robert_picked(self):
        """Robert's Dec 3 review of Via Carota's photos: what he kept and what he threw out."""
        kept = ("7_A_FriedArtichokes_v9-183", "16_A_FavaBeanSalad_v3-191", "1_15_E_GrilledOysters_v4-134",
                "9_A_SteamedArtichoke_v2-200", "1_40_A_SoupAuPistou_v1-493", "41_A_PotatoesAndAnchovies_v7-061",
                "58_D_BroiledPeaches_v2-470")
        out = ("51_HBL_Pickles_v1-276", "2_39_I_Tomatoes_v2-477", "1_37_BAL_Anchovies_v2-368", "12_I_Scallops_v3-028",
               "15_I_FavaShucking_v2-135", "35_EP_Barware_v3-047", "29_AP_SalmonRillette_v1-043",
               "62_D_ChocolateMousse_v3-631", "57_D_EspressoGranita_v5-437", "36_I_Rooster&Duck_v7-071",
               "1_9_AFWAC_Cheese_Glossary_v3-335", "1416261235.927403.IMG_9656", "IMG_2418", "photo+3")
        alts = {"41_A_PotatoesAndAnchovies_v7-061": "roasted tomatoes potatoes and sardines",
                "1_37_BAL_Anchovies_v2-368": "can of sardines", "12_I_Scallops_v3-028": "iced clams",
                "62_D_ChocolateMousse_v3-631": "spoon", "IMG_2418": "grilled chicken with sauteed vegetables",
                "photo+3": "coffee platter", "1416261235.927403.IMG_9656": "four different soups"}
        ims = [{"src": SQ + n + ".jpg", "alt": alts.get(n, "")} for n in out + kept]
        r = pick([("home", "https://viacarota.com", ims)], "Via Carota")
        got = {basename(p["src"])[0] for p in r["photos"]}
        self.assertEqual(got, set(kept))
        self.assertLessEqual(len(r["strip"]), 5)
        self.assertTrue(all(p["caption"] is None for p in r["photos"]))


class Sizes(unittest.TestCase):
    def test_headers(self):
        png = b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + struct.pack(">II", 1200, 800)
        self.assertEqual(image_size(png), (1200, 800))
        jpg = b"\xff\xd8" + b"\xff\xe0" + struct.pack(">H", 4) + b"JF" + b"\xff\xc0" + struct.pack(">HBHH", 17, 8, 600, 900)
        self.assertEqual(image_size(jpg + b"\x00" * 16), (900, 600))
        self.assertIsNone(image_size(b"nope"))
        rgba = png + b"\x08\x06\x00\x00\x00"  # bit depth 8, colour type 6 (RGBA)
        self.assertEqual(image_info(rgba)[2], True)
        self.assertEqual(image_info(jpg + b"\x00" * 16), (900, 600, False))


if __name__ == "__main__":
    unittest.main()
