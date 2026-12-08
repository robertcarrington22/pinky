"""card_qa: python -m unittest card_qa_test (from scripts/enrich). Each rule the card-qa agent adds
gets a case here, with the real place it came from."""

import unittest

from card_qa import (build_card, chain_locations, clean_url, hours_problem, img_key, loc_key, low_info, names_loc,
                     page_texts, phone_problem, text_problem)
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
        self.assertNotIn("menu_url", c)
        c = build_card(summ(menu_url="https://www.viacarota.com/menu"), EMPTY)
        self.assertEqual((c["menu_url"], c["menu_host"]), ("https://www.viacarota.com/menu", "viacarota.com"))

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
        self.assertEqual(c["health"]["grade"], "A")
        self.assertEqual(c["small_print"], [{"label": "Health inspection: A, Oct 2025", "source": "NYC Health"},
                                            {"label": "drinks", "source": "NY State Liquor Authority"},
                                            {"label": "outdoor tables", "source": "Dining Out NYC"}])

    def test_instagram_from_wikidata(self):
        c = build_card(summ(name="El Museo del Barrio", instagram="elmuseo", sources={"instagram": "wikidata"}), EMPTY)
        self.assertEqual(c["instagram"], "elmuseo")

    def test_menu_page_and_ordering_site(self):
        c = build_card(summ(website="https://pinkfrogcafe.com/", menu_url="https://pinkfrogcafe.com/?page_id=11116"), EMPTY)
        self.assertIn("menu_url", c)
        c = build_card(summ(website="https://penang.com/", menu_url="https://penang.fronteats.com/"), EMPTY)
        self.assertIn("menu_url", c)

    def test_facts_long_and_modern(self):
        old = "In a 1901 building in the Gansevoort Market Historic District, designed by Trowbridge & Livingston"
        new = "In a building from around 2007 in the South Village Historic District"
        c = build_card(summ(facts=[{"text": old, "source": "lpc"}, {"text": new, "source": "lpc"}]), EMPTY)
        # the architect goes: the sentence is past one short line
        self.assertEqual([f["text"] for f in c["good_to_know"]], ["In a 1901 building in the Gansevoort Market Historic District"])

    def test_quote_shared_or_seo(self):
        q = {"text": "Classic American comfort food and late-night drinks in the heart of Greenwich Village.", "credit": "x"}
        self.assertIn("quote", build_card(summ(quote=q), EMPTY))
        ctx = {**EMPTY, "text_hosts": {fold(q["text"]): 4}}
        self.assertNotIn("quote", build_card(summ(quote=q), ctx))
        seo = {"text": "The best pizza in Brooklyn, voted number one by our happy customers every year.", "credit": "x"}
        self.assertNotIn("quote", build_card(summ(quote=seo), EMPTY))

    def test_quote_ad_press_dangling_filler(self):
        def why(t, **kw):
            c = build_card(summ(quote={"text": t, "credit": "x"}, **kw), EMPTY)
            return None if "quote" in c else [d["rule"] for d in c["dropped"] if d["field"] == "quote"][0]
        # Picky Barista
        self.assertEqual(why("Picky Barista is a family-owned, cozy, and hip coffee shop with a European vibe at 3 "
                             "locations in Manhattan. Join us today for the best cup of coffee and homemade pastry.",
                             name="Picky Barista"), "an advertising call to action")
        # Sammy's Halal
        self.assertEqual(why("Halal platters, gyros and fresh falafel. Visit our 5 convenient locations across the city."),
                         "an advertising call to action")
        # New York Neo-Futurists
        self.assertEqual(why("The New York Neo-Futurists give you more plays less time. “This podcast is a treasure "
                             "chest,” writes Jose Solís for the NY Times. Wild fun unique storytelling.",
                             name="New York Neo-Futurists"), "a critic's quote (a review)")
        # Electric Lady Studios
        self.assertEqual(why("Eventually they would record this abstract universal language of music in his new studio. "
                             "The Language of Peace. You dig?", name="Electric Lady Studios"),
                         "starts with a word that needs the sentence before it")
        # Sini Bistro: a theme's filler Latin without "lorem ipsum"
        self.assertEqual(why("Savor The Exquisite Flavors Here Pretium do tenetur, tristique fusce reprehenderit "
                             "praesentium luctus veritatis eleifend quod feugiat.", name="Sini Bistro"), "website template text")
        # good ones stay: a plain description, and "now" that isn't a call to action
        self.assertIsNone(why("Via Carota is the West Village gastroteca where Jody Williams and Rita Sodi cook Italian food."))
        self.assertIsNone(why("A neighborhood bakery since 1979, now run by the founder's grandchildren in Astoria."))


class Site(unittest.TestCase):
    def test_hijacked_site_drops_everything_from_it(self):
        # Little Guyana Bake Shop: the domain now serves Chinese lottery spam and Highsnobiety's copy
        spam = ("【百度官方认证】欢迎访问金刚生态官网安全入口! 提供2026金刚生态彩票APP最新版本更新内容。Highsnobiety is a global "
                "fashion and media brand passionate about product and the stories that shape them.")
        s = summ(name="Little Guyana Bake Shop", kind="bakery", website="https://littleguyanabakeshop.com/",
                 quote={"text": spam, "credit": "littleguyanabakeshop.com"}, blurb=[{"text": spam, "source": "web:og"}],
                 instagram="highsnobiety", phone="7188434200",
                 sources={"instagram": "web", "phone": "directory", "cover": "web:logo"},
                 cover={"url": "https://littleguyanabakeshop.com/png/logo-800x800.png", "role": "logo_badge", "kind": "badge"})
        c = build_card(s, EMPTY)
        for k in ("website", "instagram", "quote", "cover"):
            self.assertNotIn(k, c)
        self.assertEqual(c["phone"], "7188434200")  # the directory's number isn't from the site
        # Joe's Steam Rice Roll's old domain: an English casino listicle
        q = {"text": "Discover the best crypto casinos of 2026 with fast payouts and generous welcome bonuses.", "credit": "x"}
        self.assertNotIn("website", build_card(summ(quote=q), EMPTY))

    def test_directory_site(self):
        # Happy Garden Restaurant: its "website" is a bizapedia.com company page, whose logo was the cover
        s = summ(name="Happy Garden Restaurant", website="https://www.bizapedia.com/ny/happy-garden-main-st-corp.html",
                 sources={"cover": "web:logo"},
                 cover={"url": "https://www.bizapedia.com/images/header/logo_tm_black_white.png", "role": "logo_badge"})
        c = build_card(s, EMPTY)
        self.assertNotIn("website", c)
        self.assertNotIn("cover", c)

    def test_another_trade(self):
        # Parsons Diner: its website is a dentist's
        q = ("Cosmetic, general & implant dentistry with Dr. Fady Salha, DMD — your dentist in Flushing, Queens and "
             "Midtown East, Manhattan. Book your appointment today.")
        s = summ(name="Parsons Diner", kind="breakfast", website="https://parsonssmilecenter.com/", phone="2122235100",
                 quote={"text": q, "credit": "x"}, blurb=[{"text": q, "source": "web:og"}],
                 sources={"phone": "web:jsonld", "cover": "web:room"},
                 cover={"url": "https://parsonssmilecenter.com/wp-content/uploads/2026/05/psc-07defef7b32a.webp", "role": "room"},
                 facts=[{"text": "Beer and wine only", "source": "sla"}])
        c = build_card(s, EMPTY)
        for k in ("website", "phone", "quote", "cover"):
            self.assertNotIn(k, c)
        self.assertEqual(c["good_to_know"][0]["text"], "Beer and wine only")
        # Am Thai Bistro is on Church Avenue, and it's a restaurant
        q = "Thai restaurant on Church Avenue in Brooklyn offering dine-in, pickup, delivery and catering."
        c = build_card(summ(name="Am Thai Bistro", quote={"text": q, "credit": "x"}), EMPTY)
        self.assertIn("website", c)
        # Bluestone Lane's Upper East Side café is next to the Church of the Heavenly Rest
        q = ("Bluestone Lane Upper East Side is the most unique store we've created. Located adjacent to the beautiful "
             "Church of the Heavenly Rest right on Museum Mile.")
        self.assertIn("website", build_card(summ(name="Bluestone Lane", category="coffee", website="https://bluestonelane.com/",
                                                 quote={"text": q, "credit": "x"}), EMPTY))
        # Bellmarc Realty is filed as food but bellmarc.com is its own site: a category problem, not a site one
        q = "Search Brooklyn & NYC homes for sale with Bellmarc Realty Group, NYC's most trusted broker since 1979."
        self.assertIn("website", build_card(summ(name="Bellmarc Realty", website="https://bellmarc.com/",
                                                 quote={"text": q, "credit": "x"}), EMPTY))
        # Getty Deli's site is Getty Realty, a REIT: the name says deli
        q = "Getty Realty Corp. (NYSE: GTY) is a publicly traded, net lease REIT specializing in single tenant retail real estate."
        self.assertNotIn("website", build_card(summ(name="Getty Deli", website="https://gettyrealty.com/",
                                                    quote={"text": q, "credit": "x"}), EMPTY))
        # a museum may talk about a church
        q = "A museum of colonial life in the old parish house next to the church, with tours on weekends."
        self.assertIn("website", build_card(summ(category="museum", quote={"text": q, "credit": "x"}), EMPTY))


class Pictures(unittest.TestCase):
    def test_ai_and_people_out(self):
        # Ioannis Coffee Chef's strip: an AI render of its bag, and "me.jpg"
        base = "https://www.ioanniscoffeechef.com/cdn/shop/files/"
        strip = [{"url": base + f, "role": "food"} for f in (
            "icc-east-village-cafe.jpg?v=1", "coffee-road-ethiopia.jpg?v=1", "icc-barista-equipment.jpg?v=1",
            "Agent_Image_-_Using_the_same_IOANNIS_COFFEE_CHEF_ASCEND_coffee_bag_design_shown_in_the_reference_ima_4.png?v=1",
            "me.jpg?v=1738618740&width=2200")]
        c = build_card(summ(name="Ioannis Coffee Chef", photo_strip=strip), EMPTY)
        self.assertEqual([p["url"].split("/")[-1].split("?")[0] for p in c["photos"]],
                         ["icc-east-village-cafe.jpg", "coffee-road-ethiopia.jpg", "icc-barista-equipment.jpg"])
        # M.K. Jewelry's cover
        c = build_card(summ(cover={"url": "https://mkjewelry.com/img/Gemini_Generated_Image_k2x8.png", "role": "room"}), EMPTY)
        self.assertNotIn("cover", c)
        # The Portrait Bar's own photo has its name in it
        u = "https://images.getbento.com/accounts/1a/media/images/94950ThePortraitBar_0204_WA.jpeg?w=1200"
        self.assertIn("cover", build_card(summ(name="The Portrait Bar", cover={"url": u, "role": "room"}), EMPTY))

    def test_white_logo_on_light(self):
        # Tops Diner: getbento pads its white logo with a pale grey
        tops = ("https://images.getbento.com/accounts/96/media/images/48425logo-white.png"
                "?w=1200&fit=fill&auto=compress,format&cs=origin&h=600&bg=EDEDF1&pad=100")
        c = build_card(summ(name="Tops Diner", cover={"url": tops, "role": "logo_art", "kind": "art"}), EMPTY)
        self.assertNotIn("cover", c)
        # 5 Napkin Burger: same white logo, padded with black
        five = ("https://images.getbento.com/accounts/47/media/images/79989header-nav-logo-white.png"
                "?w=1200&fit=fill&auto=compress,format&cs=origin&h=600&bg=000000&pad=100")
        self.assertIn("cover", build_card(summ(cover={"url": five, "role": "logo_badge", "kind": "badge"}), EMPTY))
        # Long Island Boat Rentals: a logo made for a white ground
        libr = "https://liboatrentals.com/wp-content/uploads/2019/12/Logo_LIBR_tall_on-white.png"
        self.assertIn("cover", build_card(summ(cover={"url": libr, "role": "logo_badge", "kind": "badge"}), EMPTY))
        # a white badge drawn on a dark theme colour stays; on no theme colour (a pale tint) it goes
        w = "https://x.com/logo-white.png"
        self.assertIn("cover", build_card(summ(cover={"url": w, "role": "logo_badge", "kind": "badge", "theme_color": "#1a1a1a"}), EMPTY))
        self.assertNotIn("cover", build_card(summ(cover={"url": w, "role": "logo_badge", "kind": "badge"}), EMPTY))


class Dec4(unittest.TestCase):
    """The Pinky Project session's render of 11 tier-3 cards (Dec 4)."""

    def test_shopify_width_filled_other_templates_out(self):
        # By Mara: every photo was ".../XMASSTICKER-ASL-LOVE-BYMARA-333_{width}x.jpg"
        u = "https://www.bymara.com/cdn/shop/files/XMASSTICKER-ASL-LOVE-BYMARA-333_{width}x.jpg?v=1760990480"
        c = build_card(summ(name="By Mara", cover={"url": u, "role": "product"}), EMPTY)
        self.assertEqual(c["cover"]["url"], u.replace("{width}", "1200"))
        c = build_card(summ(cover={"url": "https://x.com/img/a_%7Bwidth%7Dx.jpg", "role": "food"}), EMPTY)
        self.assertNotIn("cover", c)

    def test_banner_out_header_and_slider_stay(self):
        # Clic: the cover was a holiday-card banner
        u = "https://clic.com/cdn/shop/files/Holiday-Cards-2-Banner-1800x800.jpg?v=1796048600&width=1800"
        self.assertNotIn("cover", build_card(summ(name="Clic", cover={"url": u, "role": "product"}), EMPTY))
        self.assertNotIn("cover", build_card(summ(cover={"url": "https://x.com/promo9.jpg", "role": "product"}), EMPTY))
        # Taïm's slider photo is a plate
        taim = "https://taimrestaurant.com/img/taim_primary_website_slider_image_plate_1920x770_1.0_120924.jpg"
        self.assertIn("cover", build_card(summ(cover={"url": taim, "role": "food"}), EMPTY))
        # a logo named "...-header.png" is a logo, not a banner
        self.assertIn("cover", build_card(summ(cover={"url": "https://x.com/pine-logo-header.png", "role": "logo_badge"}), EMPTY))

    def test_another_company_logo(self):
        self.assertNotIn("cover", build_card(summ(name="Il Vino Torchio", cover={"url": "https://x.com/app-store-logo.png", "role": "logo_badge"}), EMPTY))
        self.assertNotIn("cover", build_card(summ(name="The Up & Up", cover={"url": "https://x.com/the-new-york-times-logo-vert.png", "role": "logo_art"}), EMPTY))
        # the venue's own name can contain the word
        self.assertIn("cover", build_card(summ(name="Eater's Pub", website="https://eaterspub.com/",
                                               cover={"url": "https://eaterspub.com/eater-logo.png", "role": "logo_art"}), EMPTY))

    def test_menu_image_and_catering_only(self):
        lion = "https://website-cdn.menusifu.com/wp-content/uploads/liondancenyc.com/2024/10/drink-image-1.jpg"
        self.assertNotIn("menu_url", build_card(summ(menu_url=lion), EMPTY))
        bv = summ(name="Burger Village", website="https://www.burgervillage.com/", menu_url="https://www.burgervillage.com/catering/")
        self.assertNotIn("menu_url", build_card(bv, EMPTY))
        both = summ(menu_url="https://www.burgervillage.com/catering/, https://www.burgervillage.com/menu/")
        self.assertEqual(build_card(both, EMPTY)["menu_url"], "https://www.burgervillage.com/menu/")

    def test_one_delivery_store_on_many_spots(self):
        dd = "https://www.doordash.com/store/burger-village-hicksville-171411/56732146/"
        s = summ(name="Burger Village", order_url={"url": dd, "provider": "doordash"})
        self.assertNotIn("order", build_card(s, dict(EMPTY, order_spots={dd: 4})))
        self.assertIn("order", build_card(s, EMPTY))
        # Magnolia's DoorDash group page (every location) isn't a store page
        mag = "https://magnoliabakery.order.online/business-group/10014197"
        s = summ(order_url={"url": mag, "provider": "doordash"})
        self.assertIn("order", build_card(s, dict(EMPTY, order_spots={mag: 9})))

    def test_bar_morning_hours_its_site_contradicts(self):
        # Orient Express: OSM "Mo-We 07:00-15:00, 17:00-01:00", its contact page "Monday 5pm - 12am"
        osm = {d: [["07:00", "15:00"], ["17:00", "01:00"]] for d in ("mon", "tue", "wed", "thu", "fri", "sat", "sun")}
        site = {d: [["17:00", "24:00"]] for d in ("mon", "tue", "wed", "thu", "fri", "sat", "sun")}
        s = summ(name="Orient Express Cocktail Bar", category="bar", kind="bar", hours=osm, hours_site_text=site,
                 sources={"hours": "osm"})
        self.assertNotIn("hours", build_card(s, EMPTY))
        # Irish Haven opens at 8 and no page of its own says otherwise
        s = summ(name="Irish Haven", category="bar", kind="bar", hours={d: [["08:00", "04:00"]] for d in osm},
                 sources={"hours": "osm"})
        self.assertIn("hours", build_card(s, EMPTY))
        # a restaurant's lunch isn't judged by this
        s = summ(category="food", hours=osm, hours_site_text=site, sources={"hours": "osm"})
        self.assertIn("hours", build_card(s, EMPTY))


class Dec8(unittest.TestCase):
    """Sites we couldn't read (refused, timed out) link to the directory's website (summarize.directory_site)."""

    def unread(self, pid, phone):
        return summ(place_id=pid, name="L'Artusi", website="http://www.lartusi.com/", phone=phone,
                    sources={"website": "directory", "phone": "directory"},
                    website_trust={"ok": False, "chain": False, "why": ["status blocked"]})

    def test_the_card_keeps_the_directory_website(self):
        card = build_card(self.unread("p1", "2122555224"), EMPTY)
        self.assertEqual(card["website"], "http://www.lartusi.com/")
        self.assertEqual(card["phone"], "2122555224")

    def test_a_directory_link_does_not_merge_places_for_the_shared_counts(self):
        from card_qa import shared_counts
        # four directory rows with one phone and one (unread) site count as four places, as before Dec 8
        rows = [self.unread(f"p{i}", "2125550100") for i in range(4)]
        self.assertEqual(shared_counts(rows)["phone_spots"]["2125550100"], 4)


class Chains(unittest.TestCase):
    """Robert (Dec 8): Russ & Daughters at the Brooklyn Navy Yard showed the 179 E Houston St storefront,
    the Houston St phone and the Toast order link. One site, several locations: a location's facts stay
    on that location; the brand's things stay on all of them."""

    STORE = ("https://images.squarespace-cdn.com/content/v1/57be/1496-2SB0/"
             "facade+179+E+Houston+St+Russ+%26+Daughters_storefront+shop.jpg")
    LOGO = {"url": "https://www.russanddaughters.com/assets/images/big-logo.jpg", "role": "logo_art", "kind": "art",
            "page": "https://www.russanddaughters.com/", "credit": "russanddaughters.com"}
    ORDER = {"url": "https://order.toasttab.com/online/locations/9b08/default", "provider": "toast"}

    def rows(self):
        def rd(pid, site, **kw):
            s = summ(place_id=pid, name="Russ & Daughters", website=site, phone="2124754880", logos=[self.LOGO],
                     sources={"website": "web", "cover": "web:room", "phone": "directory", "order_url": "web",
                              "hours": "osm", "logos": "web"},
                     cover={"url": self.STORE, "role": "room", "page": "https://shop.russanddaughters.com/",
                            "credit": "russanddaughters.com"},
                     order_url=self.ORDER, hours=WEEK, photo_strip=[img(n, "russanddaughters.com") for n in range(3)])
            s.update(kw)
            return s
        return [rd("houston", "https://www.russanddaughters.com/"),
                rd("navy", "https://www.russanddaughters.com/"),
                rd("34th", "https://shop.russanddaughters.com/34thst",
                   cover={"url": "https://images.squarespace-cdn.com/content/v1/57be/1680/Pickles+from+the+Barrel.jpg",
                          "role": "room", "page": "https://shop.russanddaughters.com/34thst"},
                   order_url={"url": "https://order.toasttab.com/online/russanddaughters34th", "provider": "toast"}),
                summ(place_id="cafe", name="Russ & Daughters Cafe", website="https://www.russanddaughterscafe.com/",
                     phone="2124754881", sources={"phone": "directory"})]

    PLACES = {"houston": {"address": "179 E Houston St", "lat": 40.72275, "lng": -73.98822},
              "navy": {"address": "141 Flushing Ave", "lat": 40.69822, "lng": -73.97103},
              "34th": {"address": "502 W 34th St", "lat": 40.75452, "lng": -73.99946},
              "cafe": {"address": "127 Orchard St", "lat": 40.71965, "lng": -73.98964}}
    SITES = [("https://www.russanddaughters.com/", "https://www.russanddaughters.com/",
              "Call in an advance order at the Shop (212-475-4880) for courier or pick-up. Or come by 179 E.\n"
              "Houston St. and take a number. Visit us or order online at Russ & Daughters Brooklyn", {}),
             ("https://shop.russanddaughters.com/34thst", "https://shop.russanddaughters.com/34thst",
              "Russ & Daughters 34th St. 502 West 34th Street, New York, NY 10001 Open every day: 8:00AM - 4:00PM "
              "179 E. Houston St, NYC 212.475.4880, ext. 1",
              {"subpages": {"contact": {"url": "https://shop.russanddaughters.com/locations",
                                        "text": "179 E Houston St, 141 Flushing Ave, 502 W 34th St. 212-475-4880"}}})]

    def cards(self):
        rows = self.rows()
        ctx = dict(EMPTY, locations=chain_locations(rows, self.PLACES, page_texts(self.SITES)))
        return {s["place_id"]: build_card(s, ctx) for s in rows}

    def test_navy_yard_loses_houston_st(self):
        c = self.cards()["navy"]
        self.assertNotIn("phone", c)  # the Houston St number (the site's home page gives it with that address)
        self.assertNotIn("order", c)  # the home page's order link is Houston St's
        self.assertEqual(c["cover"]["url"], self.LOGO["url"])  # the storefront photo names 179 E Houston St
        self.assertEqual(c["cover"]["kind"], "logo_art")
        # the brand's things stay, and the OpenStreetMap hours are this location's own listing
        self.assertEqual(c["website"], "https://www.russanddaughters.com/")
        self.assertEqual(len(c["photos"]), 3)
        self.assertIn("hours", c)
        self.assertTrue(any(d["field"] == "phone" and "another location" in d["rule"] for d in c["dropped"]))

    def test_dropped_order_link_doesnt_come_back_as_the_menu(self):
        # Noribar, Dec 8: the menu row had been the order link's duplicate; with the order gone it showed alone
        rows = self.rows()
        rows[1]["menu_url"] = self.ORDER["url"]
        ctx = dict(EMPTY, locations=chain_locations(rows, self.PLACES, page_texts(self.SITES)))
        c = build_card(rows[1], ctx)
        self.assertNotIn("menu_url", c)
        self.assertNotIn("order", c)

    def test_houston_keeps_its_own(self):
        c = self.cards()["houston"]
        self.assertEqual(c["phone"], "2124754880")
        self.assertEqual(c["order"]["url"], self.ORDER["url"])
        self.assertEqual(c["cover"]["url"], self.STORE)

    def test_34th_keeps_its_page_not_the_number(self):
        c = self.cards()["34th"]
        self.assertIn("Pickles", c["cover"]["url"])  # its own location page's photo
        self.assertEqual(c["order"]["url"], "https://order.toasttab.com/online/russanddaughters34th")
        self.assertNotIn("phone", c)  # 212-475-4880 is Houston St's

    def test_one_location_is_not_a_chain(self):
        self.assertEqual(self.cards()["cafe"]["phone"], "2124754881")
        rows = self.rows()[:2]  # two listings, one shop: nothing goes
        places = dict(self.PLACES, navy=self.PLACES["houston"])
        self.assertEqual(chain_locations(rows, places, page_texts(self.SITES)), {})

    def test_cant_tell_drops_from_all(self):
        sites = [("https://www.russanddaughters.com/", None, "Bagels and lox since 1914. 212-475-4880", {})]
        rows = self.rows()[:2]
        loc = chain_locations(rows, self.PLACES, page_texts(sites))
        for pid in ("houston", "navy"):
            self.assertIn("phone", loc[pid]["drop"])
            self.assertIn("order", loc[pid]["drop"])
        self.assertNotIn("cover", loc["houston"]["drop"])  # the photo's file name still says 179 E Houston St

    def test_addresses(self):
        self.assertEqual(loc_key("502 W 34th St"), ("502", "34"))
        self.assertEqual(loc_key("35-01 36th St"), ("35 01", "36"))
        self.assertEqual(loc_key("1000 Fifth Avenue"), ("1000", "5"))
        self.assertIsNone(loc_key("Central Park"))
        self.assertTrue(names_loc(fold("1000 5th Ave"), ("1000", "5")))
        self.assertTrue(names_loc(fold("502 West 34th Street"), ("502", "34")))
        self.assertFalse(names_loc(fold("1179 E Houston St"), ("179", "houston")))


if __name__ == "__main__":
    unittest.main()
