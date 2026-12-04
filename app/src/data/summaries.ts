// A place's summary for the card (lib/placeCard): what the scraper found and checked about it.
// Nothing is in the live database yet (poi_details waits on Robert's yes), so for now this holds
// demo summaries for a few places, copied from the scraper's card output on Dec 3, 2026
// (scripts/enrich/out/cards.jsonl), and only in dev builds. When poi_details is live, this asks
// it like data/details asks place_details, and the demo goes.
import type { PlaceSummary } from '@/lib/placeCard';

const SQ = 'https://images.squarespace-cdn.com/content/v1/609dae90c469194aa5b1f0a9';
const week = (o: string, c: string, weekend: [string, string] = [o, c]) => ({
  mon: [[o, c]] as [string, string][],
  tue: [[o, c]] as [string, string][],
  wed: [[o, c]] as [string, string][],
  thu: [[o, c]] as [string, string][],
  fri: [[o, c]] as [string, string][],
  sat: [weekend],
  sun: [weekend],
});

const DEMO: Record<string, PlaceSummary> = {
  // Rich: cover, Instagram, four actions, booking and pickup, a strip, their words, three facts.
  'via carota': {
    website: 'https://www.viacarota.com/',
    phone: '2122551962',
    instagram: 'viacarota',
    cover: { url: `${SQ}/1620946666187-QZ2P0V2SV0NFI34OIMU9/1_15_E_GrilledOysters_v4-134.jpg`, kind: 'photo', credit: 'viacarota.com' },
    hours: week('11:00', '23:00', ['10:00', '23:00']),
    booking: { url: 'https://resy.com/cities/new-york-ny/venues/via-carota', provider: 'resy' },
    order: { url: 'https://order.online/store/995599?pickup=true', provider: 'doordash' },
    photos: [
      '1620946666166-SMC468I4RJNSJGDXO9E8/1_40_A_SoupAuPistou_v1-493.jpg',
      '1620946666207-XJKJ8S3D0OSYPJNIIAJN/7_A_FriedArtichokes_v9-183.jpg',
      '1620946666214-NBZOLM8SQCK5APNP79ZM/9_A_SteamedArtichoke_v2-200.jpg',
      '1620946770158-HBU398248KUONWW60KLP/16_A_FavaBeanSalad_v3-191.jpg',
      '1620946770144-KOTWGJ8SEUVAWWLRJROU/10_A_BraisedArtichoke_v4-287.jpg',
    ].map((f) => ({ url: `${SQ}/${f}`, credit: 'viacarota.com' })),
    quote: {
      text: 'Via Carota is the West Village, NYC, gastroteca where cherished downtown chefs Jody Williams and Rita Sodi cook deeply appealing Italian food.',
      credit: 'viacarota.com',
      url: 'https://www.viacarota.com/',
    },
    good_to_know: [
      { text: 'Beer, wine and spirits', source: 'sla' },
      { text: 'Tables outside on the sidewalk', source: 'dining_out' },
      { text: 'In an 1889 building in the Greenwich Village Historic District', source: 'lpc' },
    ],
    small_print: [
      { label: 'Health inspection: A, Oct 2025', source: 'NYC Health' },
      { label: 'drinks', source: 'State Liquor Authority' },
      { label: 'outdoor tables', source: 'Dining Out NYC' },
      { label: 'building', source: 'Landmarks Preservation Commission' },
    ],
  },
  // Logo art as the cover, a menu, no photos. (Its scraped hours, 7 AM to 4 PM, look like another
  // business's, so they're left out here.)
  lilia: {
    website: 'https://www.lilianewyork.com/',
    phone: '7185763095',
    instagram: 'lilianewyork',
    cover: {
      url: 'https://images.getbento.com/accounts/7bf67b2820625f9f7c33d7b0403a8cca/media/images/17424lilia-logo.png?w=1200&fit=fill&auto=compress,format&cs=origin&h=600&bg=EDEDF1&pad=100',
      kind: 'logo_art',
      credit: 'lilianewyork.com',
    },
    booking: { url: 'https://resy.com/cities/new-york-ny/venues/lilia', provider: 'resy' },
    menu_url: 'https://www.lilianewyork.com/menu/',
    menu_host: 'lilianewyork.com',
    quote: {
      text: 'Lilia brings the best of Italy to Williamsburg where wood fired seafood, hand crafted pastas, classic Italian cocktails and warm hospitality come together to create a casual dining experience.',
      credit: 'lilianewyork.com',
      url: 'https://www.lilianewyork.com/',
    },
    good_to_know: [
      { text: 'Beer, wine and spirits', source: 'sla' },
      { text: 'Tables outside on the sidewalk', source: 'dining_out' },
    ],
    small_print: [
      { label: 'Health inspection: A, Nov 2025', source: 'NYC Health' },
      { label: 'drinks', source: 'State Liquor Authority' },
      { label: 'outdoor tables', source: 'Dining Out NYC' },
    ],
  },
  // Thin: a website and a menu, no booking, fewer than three good photos.
  'tavern on jane': {
    website: 'https://tavernonjane.com/',
    phone: '2126752526',
    instagram: 'tavernonjane',
    hours: week('12:00', '04:00', ['11:00', '04:00']),
    menu_url: 'https://tavernonjane.com/menu/dinner',
    menu_host: 'tavernonjane.com',
    quote: { text: 'Classic American comfort food and late-night drinks in the heart of Greenwich Village.', credit: 'tavernonjane.com', url: 'https://tavernonjane.com/' },
    good_to_know: [
      { text: 'Here since 1995', source: 'web' },
      { text: 'In an 1842 building in the Greenwich Village Historic District', source: 'lpc' },
      { text: 'Mid-priced ($$)', source: 'web' },
    ],
    small_print: [
      { label: 'Health inspection: A, May 2025', source: 'NYC Health' },
      { label: 'year, price and phone', source: 'tavernonjane.com' },
      { label: 'building', source: 'Landmarks Preservation Commission' },
    ],
  },
  // Bare: no website, no phone, no cover. Three actions, Directions in place of Website.
  'three brothers bar': {
    good_to_know: [{ text: 'Beer, wine and spirits', source: 'sla' }],
    small_print: [
      { label: 'Health inspection: A, Aug 2026', source: 'NYC Health' },
      { label: 'drinks', source: 'State Liquor Authority' },
    ],
  },
  // The Michelin sticker. The stars are a stand-in until the scraper reads the Guide.
  'le bernardin': {
    website: 'https://www.le-bernardin.com/home',
    phone: '2125541515',
    cover: {
      url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/49/Interior_of_Le_Bernardin.jpg/960px-Interior_of_Le_Bernardin.jpg',
      kind: 'photo',
      credit: 'Arnold Gatilao / Wikimedia Commons, CC BY 2.0',
    },
    michelin: { award: 3, url: 'https://guide.michelin.com/us/en/new-york-state/new-york/restaurant/le-bernardin' },
    hours: {
      mon: [['12:00', '14:30'], ['17:15', '22:30']],
      tue: [['12:00', '14:30'], ['17:15', '22:30']],
      wed: [['12:00', '14:30'], ['17:15', '22:30']],
      thu: [['12:00', '14:30'], ['17:15', '22:30']],
      fri: [['12:00', '14:30'], ['17:15', '23:00']],
      sat: [['17:15', '23:00']],
      sun: [],
    },
    good_to_know: [
      { text: 'Three Michelin stars', source: 'michelin' },
      { text: 'Here since 1972', source: 'wikidata' },
    ],
    small_print: [
      { label: 'Health inspection: A, Oct 2026', source: 'NYC Health' },
      { label: 'stars', source: 'Michelin Guide' },
      { label: 'year', source: 'Wikidata' },
    ],
  },
};

const fold = (name: string) => name.toLowerCase().replace(/\s+/g, ' ').trim();

/** This place's summary, or undefined when there isn't one (the card then closes up). */
export function placeSummary(name: string): PlaceSummary | undefined {
  return __DEV__ ? DEMO[fold(name)] : undefined;
}
