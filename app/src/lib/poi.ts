// "What's here?" When you press and hold, the map names the real places around
// your finger so you can pick one instead of typing.
//
// Sources, nearest first:
//  1. Places already on Places (canonical ids, so picking one dedupes for free).
//  2. A POI directory. Mock/dev mode asks OpenStreetMap (Overpass). Production
//     reads a PostGIS copy of the Foursquare Open Source Places dataset for NYC
//     via the `nearby_pois` RPC (see docs/DESIGN.md §12): free, owned, no API quota.

import { distanceM } from './geo.ts';
import type { Category, LatLng, Place } from './types.ts';

export type Poi = {
  /** Places id when it's already on Places, else `osm:<type>/<id>` / `fsq:<id>`. */
  id: string;
  name: string;
  category: Category;
  coord: LatLng;
  address?: string;
  /** Set when this is an existing Places place. */
  placeId?: string;
  distanceM: number;
};

const AMENITY: Record<string, Category> = {
  restaurant: 'food',
  fast_food: 'food',
  food_court: 'food',
  ice_cream: 'food',
  cafe: 'coffee',
  bar: 'bar',
  pub: 'bar',
  biergarten: 'bar',
  nightclub: 'music',
  music_venue: 'music',
  theatre: 'music',
  arts_centre: 'museum',
  cinema: 'other',
  library: 'other',
};
const SHOP_FOOD = new Set(['bakery', 'deli', 'pastry', 'cheese', 'butcher', 'confectionery', 'chocolate']);

/** Map OpenStreetMap tags onto our categories; undefined = not a place people go. */
export function categoryFromOsm(tags: Record<string, string>): Category | undefined {
  if (tags.amenity && AMENITY[tags.amenity]) return AMENITY[tags.amenity];
  if (tags.shop === 'coffee' || tags.shop === 'tea') return 'coffee';
  if (tags.shop && SHOP_FOOD.has(tags.shop)) return 'food';
  if (tags.shop) return 'shop';
  if (tags.tourism === 'museum' || tags.tourism === 'gallery') return 'museum';
  if (tags.tourism === 'viewpoint') return 'view';
  if (tags.leisure === 'park' || tags.leisure === 'garden' || tags.leisure === 'playground') return 'park';
  if (tags.tourism === 'attraction') return 'other';
  return undefined;
}

const key = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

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
    out.push({ id: p.id, placeId: p.id, name: p.name, category: p.category, coord: p.coord, address: p.address, distanceM: d });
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
