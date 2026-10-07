// What a place is, one level finer than its category: a butcher, not just "a shop".
// Category still drives color, lenses and bubbles (one thing per lens); kind only picks
// the icon and the little label, so a meat market shows a steak and a ramen bar shows
// noodles. scripts/fsq/extract_nyc.py reads this table (via node) to tag the POI
// directory, so it is the single source of truth for kinds.
import type { Category } from './types.ts';

type KindDef = {
  category: Category;
  /** MaterialCommunityIcons glyph name. */
  icon: string;
  label: string;
  /** Matches a folded (lowercase, unaccented) place name. Order in KINDS matters: first match wins. */
  words?: RegExp;
};

export const KINDS = {
  // Specific kinds first ("Halal Meat & Grocery" is a butcher); the generic catch-alls
  // (shop, bar, park, restaurant...) come last so "Coffee Shop" is coffee, not a shop.
  butcher: { category: 'shop', icon: 'food-steak', label: 'Butcher', words: /\b(butcher|butchers|meats?|carniceria|boucherie|glatt|poultry)\b/ },
  fishmarket: { category: 'shop', icon: 'fish', label: 'Fish market', words: /\b(fish market|fishmonger|seafood market)\b/ },
  cheese: { category: 'shop', icon: 'cheese', label: 'Cheese shop', words: /\b(cheese shop|cheesemonger|fromagerie)\b/ },
  liquor: { category: 'shop', icon: 'bottle-wine', label: 'Wine & spirits', words: /\b(liquors?|wine (and|&) spirits|spirits|wine shop)\b/ },
  sweets: { category: 'shop', icon: 'candy', label: 'Sweets', words: /\b(candy|chocolates?|confection\w*|sweets)\b/ },
  market: { category: 'shop', icon: 'basket', label: 'Market', words: /\b(farmers market|greenmarket|flea market|flea|bazaar)\b/ },
  bodega: { category: 'shop', icon: 'storefront-outline', label: 'Bodega', words: /\b(bodega|convenience|newsstand|mini ?mart|deli (&|and|n) grocery|deli grocery|grocery (&|and|n) deli)\b/ },
  grocery: { category: 'shop', icon: 'cart', label: 'Grocery', words: /\b(grocery|groceries|grocer|supermarkets?|food market|foodtown|key food|trader joe'?s|whole foods)\b/ },
  books: { category: 'shop', icon: 'book-open-variant', label: 'Bookstore', words: /\b(books|bookstore|bookshop|booksellers)\b/ },
  records: { category: 'shop', icon: 'album', label: 'Records', words: /\b(records|vinyl)\b/ },
  clothes: { category: 'shop', icon: 'hanger', label: 'Clothes', words: /\b(vintage|thrift|boutique|apparel|clothing)\b/ },
  flowers: { category: 'shop', icon: 'flower', label: 'Flowers', words: /\b(florist|flowers)\b/ },
  plants: { category: 'shop', icon: 'sprout', label: 'Plants', words: /\b(plants|nursery|garden center)\b/ },

  boba: { category: 'coffee', icon: 'cup-outline', label: 'Bubble tea', words: /\b(boba|bubble tea|milk tea)\b/ },
  tea: { category: 'coffee', icon: 'tea', label: 'Tea', words: /\b(tea|teas|matcha|chai)\b/ },
  coffee: { category: 'coffee', icon: 'coffee', label: 'Coffee', words: /\b(coffee|cafe|espresso|roasters?|roastery|latte)\b/ },

  karaoke: { category: 'bar', icon: 'microphone-variant', label: 'Karaoke', words: /\b(karaoke)\b/ },
  winebar: { category: 'bar', icon: 'glass-wine', label: 'Wine bar', words: /\b(wine bar|vino|enoteca|wine)\b/ },
  beer: { category: 'bar', icon: 'glass-mug-variant', label: 'Beer', words: /\b(pub|brewery|brewing|beer|tavern|taproom|biergarten|beer garden|ale house|alehouse)\b/ },

  jazz: { category: 'music', icon: 'saxophone', label: 'Jazz', words: /\b(jazz|blues)\b/ },
  comedy: { category: 'music', icon: 'emoticon-lol-outline', label: 'Comedy', words: /\b(comedy|improv|comedy cellar)\b/ },
  theater: { category: 'music', icon: 'drama-masks', label: 'Theater', words: /\b(theater|theatre|playhouse|playwrights)\b/ },
  cinema: { category: 'music', icon: 'movie-open-outline', label: 'Movies', words: /\b(cinema|cinemas|film forum|movie|movies|metrograph|nitehawk|alamo drafthouse|imax)\b/ },
  club: { category: 'music', icon: 'speaker', label: 'Club', words: /\b(nightclub|discotheque)\b/ },

  gallery: { category: 'museum', icon: 'palette-outline', label: 'Gallery', words: /\b(gallery|galleries|projects|art space)\b/ },
  publicart: { category: 'museum', icon: 'spray', label: 'Public art', words: /\b(mural|sculpture|street art)\b/ },

  dogpark: { category: 'park', icon: 'dog-side', label: 'Dog run', words: /\b(dog run|dog park)\b/ },
  playground: { category: 'park', icon: 'seesaw', label: 'Playground', words: /\b(playground)\b/ },
  beach: { category: 'park', icon: 'beach', label: 'Beach', words: /\b(beach)\b/ },
  waterfront: { category: 'park', icon: 'ferry', label: 'Waterfront', words: /\b(pier|marina|harbor|waterfront|boat ?house)\b/ },
  trail: { category: 'park', icon: 'hiking', label: 'Trail', words: /\b(trail|greenway)\b/ },
  garden: { category: 'park', icon: 'flower-tulip-outline', label: 'Garden', words: /\b(garden|gardens|botanical|conservatory)\b/ },

  rooftop: { category: 'view', icon: 'weather-sunset', label: 'Rooftop', words: /\b(rooftop|roof deck|roof)\b/ },
  bridge: { category: 'view', icon: 'bridge', label: 'Bridge', words: /\b(bridge)\b/ },
  monument: { category: 'view', icon: 'pillar', label: 'Landmark', words: /\b(monument|memorial|statue|arch|obelisk)\b/ },

  pizza: { category: 'food', icon: 'pizza', label: 'Pizza', words: /\b(pizza|pizzeria|pizzas|slice)\b/ },
  bagel: { category: 'food', icon: 'bread-slice', label: 'Bagels', words: /\b(bagels?|bialys?)\b/ },
  bakery: { category: 'food', icon: 'food-croissant', label: 'Bakery', words: /\b(bakery|bakeshop|bakehouse|patisserie|boulangerie|pastry|pastries|panaderia|breads?)\b/ },
  dessert: { category: 'food', icon: 'ice-cream', label: 'Sweets', words: /\b(ice cream|gelato|gelateria|creamery|froyo|dessert|desserts|donuts?|doughnuts?|cupcakes?|cookies?|cakes?)\b/ },
  noodles: { category: 'food', icon: 'noodles', label: 'Noodles', words: /\b(ramen|noodles?|pho|udon|soba|lamian)\b/ },
  sushi: { category: 'food', icon: 'rice', label: 'Japanese', words: /\b(sushi|omakase|izakaya|yakitori|japanese)\b/ },
  chinese: { category: 'food', icon: 'food-takeout-box-outline', label: 'Chinese', words: /\b(dumplings?|dim sum|szechuan|sichuan|hunan|cantonese|wonton|chinese)\b/ },
  tacos: { category: 'food', icon: 'taco', label: 'Mexican', words: /\b(tacos?|taqueria|burritos?|mexican|tortilleria)\b/ },
  burger: { category: 'food', icon: 'hamburger', label: 'Burgers', words: /\b(burgers?|shake shack)\b/ },
  chicken: { category: 'food', icon: 'food-drumstick', label: 'Chicken', words: /\b(chicken|wings|poulet)\b/ },
  bbq: { category: 'food', icon: 'grill', label: 'BBQ', words: /\b(bbq|barbecue|barbeque|smokehouse)\b/ },
  steak: { category: 'food', icon: 'food-steak', label: 'Steakhouse', words: /\b(steakhouse|steak house|chophouse|steak)\b/ },
  seafood: { category: 'food', icon: 'fish', label: 'Seafood', words: /\b(seafood|oysters?|lobster|crab|clam|fish)\b/ },
  breakfast: { category: 'food', icon: 'egg-fried', label: 'Breakfast', words: /\b(breakfast|brunch|diner|pancakes?|luncheonette)\b/ },
  deli: { category: 'food', icon: 'baguette', label: 'Deli', words: /\b(deli|delicatessen|heros?|sandwich(es)?|subs|hoagies?)\b/ },
  street: { category: 'food', icon: 'food-hot-dog', label: 'Street food', words: /\b(halal cart|food truck|food cart|cart|hot dogs?|truck)\b/ },
  juice: { category: 'food', icon: 'fruit-citrus', label: 'Juice', words: /\b(juice|juicery|smoothies?|acai)\b/ },
  plant: { category: 'food', icon: 'leaf', label: 'Plant-based', words: /\b(vegan|vegetarian|plant based|salads?|sweetgreen)\b/ },
  // Catch-alls.
  shop: { category: 'shop', icon: 'shopping', label: 'Shop', words: /\b(shop|store|market|goods|emporium)\b/ },
  bar: { category: 'bar', icon: 'glass-cocktail', label: 'Bar', words: /\b(bar|cocktails?|saloon|lounge|speakeasy)\b/ },
  venue: { category: 'music', icon: 'music-note', label: 'Live music', words: /\b(ballroom|music hall|bowl|venue|stage|concert|amphitheater)\b/ },
  museum: { category: 'museum', icon: 'bank', label: 'Museum', words: /\b(museum|moma|the met|guggenheim|whitney|ps1|frick|cloisters)\b/ },
  park: { category: 'park', icon: 'tree', label: 'Park', words: /\b(park|meadow|parkway)\b/ },
  view: { category: 'view', icon: 'binoculars', label: 'View', words: /\b(view|overlook|lookout|observatory|observation deck|edge|summit)\b/ },
  restaurant: { category: 'food', icon: 'silverware-fork-knife', label: 'Restaurant', words: /\b(restaurant|kitchen|grill|bistro|trattoria|osteria|eatery|cantina|brasserie|tavola|ristorante|cafeteria|food)\b/ },
} as const satisfies Record<string, KindDef>;

export type Kind = keyof typeof KINDS;

export const KIND_IDS = Object.keys(KINDS) as Kind[];

export function isKind(k: unknown): k is Kind {
  return typeof k === 'string' && Object.hasOwn(KINDS, k);
}

function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’`]/g, "'");
}

/** The kind a name suggests ("Ottomanelli Bros Meat Market" -> butcher), or undefined. */
export function kindFromName(name: string, within?: Category): Kind | undefined {
  const n = fold(name);
  for (const k of KIND_IDS) {
    const def: KindDef = KINDS[k];
    if (within && def.category !== within) continue;
    if (def.words?.test(n)) return k;
  }
  return undefined;
}

/** Glyph for a place: its kind's when it has one that fits its category, else the category's. */
export function kindIcon(kind: string | null | undefined, category: Category, fallback: Record<Category, string>): string {
  if (isKind(kind) && KINDS[kind].category === category) return KINDS[kind].icon;
  return fallback[category];
}

export function kindLabel(kind: string | null | undefined, category: Category, fallback: Record<Category, string>): string {
  if (isKind(kind) && KINDS[kind].category === category) return KINDS[kind].label;
  return fallback[category];
}

/** The table as plain JSON (regexes as source strings), for the data scripts. */
export function kindsJson(): Record<string, { category: Category; icon: string; label: string; words: string | null }> {
  return Object.fromEntries(
    KIND_IDS.map((k) => {
      const d: KindDef = KINDS[k];
      return [k, { category: d.category, icon: d.icon, label: d.label, words: d.words?.source ?? null }];
    }),
  );
}
