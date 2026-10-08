// Which neighborhood is this? Point-in-polygon over the names New Yorkers use
// ("Little Italy", "Nolita", "Two Bridges"), built by scripts/neighborhoods/build.py
// from NYC's 2020 NTAs + OpenStreetMap neighbourhood names. Works offline. The
// database tags places from the same shapes (supabase/seed/neighborhoods.sql).

import { AREA_ZOOM, BOROUGH_ZOOM, type BubbleTier } from './bubbles.ts';
import { BUBBLE_ZOOM, distanceM } from './geo.ts';
import { NEIGHBORHOOD_ROWS } from './neighborhoods.data.ts';
import type { LatLng, Neighborhood } from './types.ts';

type Cell = Neighborhood & { rings: number[][]; bbox: [number, number, number, number] };

const CELLS: Cell[] = NEIGHBORHOOD_ROWS.map(([id, name, borough, lat, lng, rings, area]) => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rings) {
    for (let i = 0; i < r.length; i += 2) {
      minX = Math.min(minX, r[i]);
      maxX = Math.max(maxX, r[i]);
      minY = Math.min(minY, r[i + 1]);
      maxY = Math.max(maxY, r[i + 1]);
    }
  }
  return {
    id,
    name,
    borough: borough as Neighborhood['borough'],
    center: { latitude: lat, longitude: lng },
    area,
    rings,
    bbox: [minX, minY, maxX, maxY],
  };
});

export const NEIGHBORHOODS: Neighborhood[] = CELLS;

const BY_ID = new Map(CELLS.map((c) => [c.id, c]));

export function neighborhoodById(id: string): Neighborhood | undefined {
  return BY_ID.get(id);
}

/**
 * Which bubble a place in this neighborhood joins at a zoom tier, what that bubble is
 * called, and the tier above it (which names a fold of overlapping siblings).
 */
export function bubbleGroup(neighborhoodId: string, tier: BubbleTier): { group: string; name: string; parent?: string } {
  const n = BY_ID.get(neighborhoodId);
  if (!n) return { group: 'unknown', name: 'New York' };
  if (tier === 'borough') return { group: n.borough, name: n.borough };
  // No parent for areas: a fold of downtown neighborhoods called "Manhattan" would read as
  // the borough tier. "East Village +2" is clearer.
  if (tier === 'area') return { group: `${n.borough}:${n.area}`, name: n.area };
  return { group: n.id, name: n.name, parent: n.area };
}

/** Ray casting on a flat [lng, lat, lng, lat, ...] ring. */
function inRing(x: number, y: number, r: number[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i];
    const yi = r[i + 1];
    const xj = r[j];
    const yj = r[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * The neighborhood containing `coord`. Off the edge of every shape (a pier, the
 * water, a simplification sliver), fall back to the nearest neighborhood center
 * within `maxM` meters, or undefined.
 */
export function neighborhoodAt(coord: LatLng, maxM = 400): Neighborhood | undefined {
  const x = coord.longitude;
  const y = coord.latitude;
  for (const c of CELLS) {
    const [minX, minY, maxX, maxY] = c.bbox;
    if (x < minX || x > maxX || y < minY || y > maxY) continue;
    if (c.rings.some((r) => inRing(x, y, r))) return c;
  }
  let best: Cell | undefined;
  let bestD = Infinity;
  for (const c of CELLS) {
    const d = distanceM(coord, c.center);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return bestD <= maxM ? best : undefined;
}

// Where a borough's name sits when you can see the whole city.
const BOROUGH_CENTERS: Record<Neighborhood['borough'], LatLng> = {
  Manhattan: { latitude: 40.7685, longitude: -73.9772 },
  Brooklyn: { latitude: 40.6501, longitude: -73.9496 },
  Queens: { latitude: 40.7282, longitude: -73.7949 },
  Bronx: { latitude: 40.8448, longitude: -73.8648 },
  'Staten Island': { latitude: 40.5795, longitude: -74.1502 },
};

/** Bounding-box area, a cheap stand-in for size: bigger neighborhoods claim label space first. */
const extent = (c: Cell) => (c.bbox[2] - c.bbox[0]) * (c.bbox[3] - c.bbox[1]);

const LANDMARKS = new Map<BubbleTier, { group: string; name: string; center: LatLng }[]>();

/**
 * Every bubble a tier can show, with or without your places in it: the map names
 * Tribeca and the Financial District even before you've been. Areas sit on the
 * neighborhood that shares their name (East Village on East Village), else on the
 * middle of their parts.
 */
export function tierLandmarks(tier: BubbleTier): { group: string; name: string; center: LatLng }[] {
  const hit = LANDMARKS.get(tier);
  if (hit) return hit;
  let out: { group: string; name: string; center: LatLng }[];
  if (tier === 'borough') {
    out = Object.entries(BOROUGH_CENTERS).map(([b, center]) => ({ group: b, name: b, center }));
  } else if (tier === 'area') {
    const groups = new Map<string, Cell[]>();
    for (const c of CELLS) {
      const key = `${c.borough}:${c.area}`;
      const g = groups.get(key);
      if (g) g.push(c);
      else groups.set(key, [c]);
    }
    out = [...groups].map(([group, cells]) => {
      const name = cells[0].area;
      const own = cells.find((c) => c.name === name);
      const center = own
        ? own.center
        : {
            latitude: cells.reduce((s, c) => s + c.center.latitude, 0) / cells.length,
            longitude: cells.reduce((s, c) => s + c.center.longitude, 0) / cells.length,
          };
      return { group, name, center, size: cells.reduce((s, c) => s + extent(c), 0) };
    }).sort((a, b) => b.size - a.size);
  } else {
    out = CELLS.map((c) => ({ group: c.id, name: c.name, center: c.center, size: extent(c) })).sort((a, b) => b.size - a.size);
  }
  LANDMARKS.set(tier, out);
  return out;
}

/** What the map title names, and which of your places count toward it. */
export type Scope = {
  kind: 'city' | 'borough' | 'area' | 'hood';
  name: string;
  /** Shown under the name when there's nothing to count. */
  borough?: string;
  has: (neighborhoodId: string) => boolean;
};

const CITY: Scope = { kind: 'city', name: 'New York City', has: () => true };

/**
 * The title names the place that holds what you're looking at, one level above the
 * bubbles on screen: the whole city while the bubbles are boroughs, the borough while
 * they're neighborhoods, the neighborhood (East Village) while they're micro-
 * neighborhoods, and the micro-neighborhood (Alphabet City) once places show.
 * Off the edge of the city it's just New York City.
 */
export function scopeFor(zoom: number, center: LatLng): Scope {
  if (zoom < BOROUGH_ZOOM) return CITY;
  const n = neighborhoodAt(center, zoom < AREA_ZOOM ? 6000 : 1500);
  if (!n) return CITY;
  if (zoom < AREA_ZOOM) return { kind: 'borough', name: n.borough, has: (id) => BY_ID.get(id)?.borough === n.borough };
  if (zoom < BUBBLE_ZOOM) {
    return {
      kind: 'area',
      name: n.area,
      borough: n.borough,
      has: (id) => {
        const m = BY_ID.get(id);
        return m?.borough === n.borough && m.area === n.area;
      },
    };
  }
  return scopeOfNeighborhood(n.id) ?? CITY;
}

/** A single neighborhood's scope: the title while you add or look at a place there. */
export function scopeOfNeighborhood(id: string): Scope | undefined {
  const n = BY_ID.get(id);
  return n && { kind: 'hood', name: n.name, borough: n.borough, has: (other) => other === id };
}

type LabelFeature = {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: { tier: BubbleTier; name: string; group: string; been: boolean; bubble: boolean; box: number; rank: number };
};

/**
 * Every neighborhood name the map can show, at every tier, as GeoJSON for the map's
 * label layers. `been` holds the groups you have places in: those names are set darker
 * and win collisions (lower rank places first), then bigger neighborhoods. `bubbles`
 * maps the groups with a bubble on screen to its height in px: their names hang under it.
 */
export function hoodLabels(been: Set<string>, bubbles: Map<string, number> = new Map()): { type: 'FeatureCollection'; features: LabelFeature[] } {
  const features: LabelFeature[] = [];
  for (const tier of ['borough', 'area', 'hood'] as const) {
    tierLandmarks(tier).forEach((l, i) => {
      const isBeen = been.has(l.group);
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [l.center.longitude, l.center.latitude] },
        properties: { tier, name: l.name, group: l.group, been: isBeen, bubble: bubbles.has(l.group), box: bubbles.get(l.group) ?? 0, rank: (isBeen ? 0 : 10_000) + i },
      });
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Where a bubble sits: on its neighborhood's name (the label is drawn just under it). */
export function landmarkCenter(tier: BubbleTier, group: string): LatLng | undefined {
  return tierLandmarks(tier).find((l) => l.group === group)?.center;
}
