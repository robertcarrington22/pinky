// "What's here?" When you press and hold, the map names the real places around
// your finger so you can pick one instead of typing.
//
// Sources, nearest first:
//  1. Places already on Places (canonical ids, so picking one dedupes for free).
//  2. A POI directory. Mock/dev mode asks OpenStreetMap (Overpass). Production
//     reads a PostGIS copy of the Foursquare Open Source Places dataset for NYC
//     via the `nearby_pois` RPC (see docs/DESIGN.md §12): free, owned, no API quota.

import { distanceM } from './geo.ts';
import { KINDS, kindFromName, type Kind } from './kinds.ts';
import type { Category, LatLng, Place } from './types.ts';

export type Poi = {
  /** Places id when it's already on Places, else `osm:<type>/<id>` / `fsq:<id>`. */
  id: string;
  name: string;
  category: Category;
  kind?: Kind;
  coord: LatLng;
  address?: string;
  /** Set when this is an existing Places place. */
  placeId?: string;
  distanceM: number;
};

const AMENITY: Record<string, Kind | Category> = {
  restaurant: 'restaurant',
  fast_food: 'restaurant',
  food_court: 'restaurant',
  ice_cream: 'dessert',
  cafe: 'coffee',
  bar: 'bar',
  pub: 'beer',
  biergarten: 'beer',
  nightclub: 'club',
  music_venue: 'venue',
  theatre: 'theater',
  cinema: 'cinema',
  arts_centre: 'museum',
  library: 'other',
};
// OSM shop=* values that are a kind of their own; any other shop is just a shop.
const SHOP: Record<string, Kind> = {
  bakery: 'bakery',
  pastry: 'bakery',
  deli: 'deli',
  butcher: 'butcher',
  seafood: 'fishmarket',
  cheese: 'cheese',
  alcohol: 'liquor',
  wine: 'liquor',
  confectionery: 'sweets',
  chocolate: 'sweets',
  greengrocer: 'grocery',
  supermarket: 'grocery',
  convenience: 'bodega',
  books: 'books',
  music: 'records',
  clothes: 'clothes',
  second_hand: 'clothes',
  florist: 'flowers',
  coffee: 'coffee',
  tea: 'tea',
};
const LEISURE: Record<string, Kind> = { park: 'park', garden: 'garden', playground: 'playground', dog_park: 'dogpark', beach_resort: 'beach' };

/** Map OpenStreetMap tags onto our category and kind; undefined = not a place people go. */
export function classifyOsm(tags: Record<string, string>): { category: Category; kind?: Kind } | undefined {
  const named = (k: Kind | Category) =>
    k in KINDS ? { category: KINDS[k as Kind].category, kind: k as Kind } : { category: k as Category };
  let got: { category: Category; kind?: Kind } | undefined;
  if (tags.amenity && AMENITY[tags.amenity]) got = named(AMENITY[tags.amenity]);
  else if (tags.shop) got = named(SHOP[tags.shop] ?? 'shop');
  else if (tags.tourism === 'museum') got = named('museum');
  else if (tags.tourism === 'gallery') got = named('gallery');
  else if (tags.tourism === 'viewpoint') got = named('view');
  else if (tags.leisure && LEISURE[tags.leisure]) got = named(LEISURE[tags.leisure]);
  else if (tags.tourism === 'attraction') got = { category: 'other' };
  if (!got) return undefined;
  // "Restaurant" says little; "Joe's Pizza" says pizza.
  const generic = !got.kind || got.kind === 'restaurant' || got.kind === 'shop' || got.kind === 'bar';
  if (generic && tags.name) got.kind = kindFromName(tags.name, got.category) ?? got.kind;
  if (tags.cuisine === 'pizza' && got.category === 'food') got.kind = 'pizza';
  return got;
}

export function categoryFromOsm(tags: Record<string, string>): Category | undefined {
  return classifyOsm(tags)?.category;
}

const key = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

const nameKey = (s: string) => key(s.replace(/&/g, ' and ').replace(/^\s*the\s+/i, ''));

/**
 * The same place under two spellings, close together: "Pop's Pizza" and "Pop’s Pizza",
 * "The Met" and "Met", "Fanelli" and "Fanelli Cafe" (Robert, Oct 22, 2026: search offered a place
 * he'd already scored as a new place).
 */
export function samePlace(a: { name: string; coord: LatLng }, b: { name: string; coord: LatLng }, maxM = 80): boolean {
  if (distanceM(a.coord, b.coord) > maxM) return false;
  const ka = nameKey(a.name);
  const kb = nameKey(b.name);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const [short, long] = ka.length <= kb.length ? [ka, kb] : [kb, ka];
  return short.length >= 5 && long.startsWith(short);
}

/** "Within about 100 ft": the first ring searched. */
export const NEAR_M = 30;
/** Widened ring when fewer than three places are within NEAR_M (quiet blocks, parks). */
export const WIDE_M = 80;

/**
 * Merge known places and directory POIs around `at`: nearest first, at most
 * `limit`, and a directory POI that matches a known place by name collapses into it.
 * Searches ~100 ft first and widens only when that finds fewer than three.
 */
export function mergeNearby(at: LatLng, known: Place[], directory: Omit<Poi, 'distanceM'>[], limit = 8): Poi[] {
  const near = within(at, known, directory, NEAR_M);
  return (near.length >= 3 ? near : within(at, known, directory, WIDE_M)).slice(0, limit);
}

function within(at: LatLng, known: Place[], directory: Omit<Poi, 'distanceM'>[], radiusM: number): Poi[] {
  const out: Poi[] = [];
  const seen = new Set<string>();
  for (const p of known) {
    const d = distanceM(at, p.coord);
    if (d > radiusM) continue;
    seen.add(key(p.name));
    out.push({ id: p.id, placeId: p.id, name: p.name, category: p.category, kind: p.kind, coord: p.coord, address: p.address, distanceM: d });
  }
  for (const p of directory) {
    const d = distanceM(at, p.coord);
    if (d > radiusM || seen.has(key(p.name))) continue;
    seen.add(key(p.name));
    out.push({ ...p, distanceM: d });
  }
  return out.sort((a, b) => a.distanceM - b.distanceM);
}

/** Feet, rounded the way people say them: "right here", "40 ft", "250 ft". */
export function formatDistance(m: number): string {
  const ft = m * 3.281;
  if (ft < 25) return 'right here';
  return `${Math.round(ft / 10) * 10} ft`;
}
