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

/**
 * In the five boroughs? Inside a neighborhood, or within `slackM` of one's edge (piers and
 * shapes simplified past the shoreline). Search drops Newark, Jersey City and the rest
 * (Robert, Dec 5 2026); the Hudson is wider than the slack.
 */
export function inNyc(coord: LatLng, slackM = 250): boolean {
  const x = coord.longitude;
  const y = coord.latitude;
  const kx = 111320 * Math.cos((y * Math.PI) / 180);
  const ky = 110540;
  const pad = slackM / ky;
  for (const c of CELLS) {
    const [minX, minY, maxX, maxY] = c.bbox;
    if (x < minX - pad * 1.4 || x > maxX + pad * 1.4 || y < minY - pad || y > maxY + pad) continue;
    if (c.rings.some((r) => inRing(x, y, r))) return true;
    for (const r of c.rings) {
      for (let i = 0; i + 3 < r.length; i += 2) {
        if (segmentM(x, y, r[i], r[i + 1], r[i + 2], r[i + 3], kx, ky) <= slackM) return true;
      }
    }
  }
  return false;
}

/** Meters from (px, py) to the segment a-b, in a local flat projection. */
function segmentM(px: number, py: number, ax: number, ay: number, bx: number, by: number, kx: number, ky: number): number {
  const dx = (bx - ax) * kx;
  const dy = (by - ay) * ky;
  const qx = (px - ax) * kx;
  const qy = (py - ay) * ky;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, (qx * dx + qy * dy) / len)) : 0;
  return Math.hypot(qx - t * dx, qy - t * dy);
}

// Where a borough's name sits when you can see the whole city.
export const BOROUGH_CENTERS: Record<Neighborhood['borough'], LatLng> = {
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

/** What share of the land on screen a neighborhood or area needs to be the title. */
export const TITLE_SHARE = 0.5;
/** A borough is the title when this much of it is on screen and it fills this much of the view. */
const BOROUGH_IN_VIEW = 0.85;
const BOROUGH_FILLS = 0.2;
/** Or when it's this much of the land you see (zoomed into a big borough like Queens). */
const BOROUGH_SHARE = 0.6;

type Box = { minX: number; minY: number; maxX: number; maxY: number };
/** Each borough's extent, from its neighborhoods (land only). */
const BOROUGH_BOXES = (() => {
  const boxes = new Map<string, Box>();
  for (const c of CELLS) {
    const [minX, minY, maxX, maxY] = c.bbox;
    const b = boxes.get(c.borough);
    boxes.set(
      c.borough,
      b ? { minX: Math.min(b.minX, minX), minY: Math.min(b.minY, minY), maxX: Math.max(b.maxX, maxX), maxY: Math.max(b.maxY, maxY) } : { minX, minY, maxX, maxY },
    );
  }
  return boxes;
})();
const boxArea = (b: Box) => Math.max(0, b.maxX - b.minX) * Math.max(0, b.maxY - b.minY);

/**
 * The title by what's actually on screen (Robert, Oct 26, 2026: "if I can see all of Manhattan,
 * it should say Manhattan"). Up close, a grid of points over the visible map (land in the city
 * only; the rivers and New Jersey don't count) names the neighborhood or area most of it is in,
 * starting from the one under the center. Further out, a borough is the title when nearly all
 * of it is on screen and it fills a good part of the view (Manhattan is narrow: whole, it's still
 * only a fifth of the land you see), or when it's most of the land on screen. New York City
 * otherwise, and when two whole boroughs fit.
 */
export function scopeForView(center: LatLng, widthM: number, heightM: number, cols = 9, rows = 13): Scope {
  const dLat = heightM / 111_320;
  const dLng = widthM / (111_320 * Math.cos((center.latitude * Math.PI) / 180));
  const view: Box = { minX: center.longitude - dLng / 2, maxX: center.longitude + dLng / 2, minY: center.latitude - dLat / 2, maxY: center.latitude + dLat / 2 };
  const land: Neighborhood[] = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const p = { latitude: view.minY + dLat * ((i + 0.5) / rows), longitude: view.minX + dLng * ((j + 0.5) / cols) };
      const n = neighborhoodAt(p, 0);
      if (n) land.push(n);
    }
  }
  if (!land.length) return CITY;
  const boroughScope = (name: string): Scope => ({ kind: 'borough', name, has: (id) => BY_ID.get(id)?.borough === name });
  // The center's place; over water, the one with the most land on screen.
  const mid = neighborhoodAt(center, 0)?.id ?? mostCommon(land, (n) => n.id);
  const here = land.find((n) => n.id === mid) ?? BY_ID.get(mid);
  const share = (fits: (n: Neighborhood) => boolean) => land.filter(fits).length / land.length;
  if (here && share((n) => n.id === here.id) >= TITLE_SHARE) return scopeOfNeighborhood(here.id) ?? CITY;
  if (here && share((n) => n.borough === here.borough && n.area === here.area) >= TITLE_SHARE) {
    return { kind: 'area', name: here.area, borough: here.borough, has: (id) => BY_ID.get(id)?.borough === here.borough && BY_ID.get(id)?.area === here.area };
  }
  const whole = [...BOROUGH_BOXES.entries()].filter(([, b]) => {
    const inside: Box = { minX: Math.max(b.minX, view.minX), maxX: Math.min(b.maxX, view.maxX), minY: Math.max(b.minY, view.minY), maxY: Math.min(b.maxY, view.maxY) };
    return boxArea(inside) >= BOROUGH_IN_VIEW * boxArea(b) && boxArea(b) >= BOROUGH_FILLS * boxArea(view);
  });
  if (whole.length === 1) return boroughScope(whole[0][0]);
  if (whole.length > 1) return CITY;
  const top = mostCommon(land, (n) => n.borough);
  if (share((n) => n.borough === top) >= BOROUGH_SHARE) return boroughScope(top);
  return CITY;
}

function mostCommon<T>(items: T[], key: (t: T) => string): string {
  const counts = new Map<string, number>();
  for (const t of items) counts.set(key(t), (counts.get(key(t)) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

/** A single neighborhood's scope: the title while you add or look at a place there. */
export function scopeOfNeighborhood(id: string): Scope | undefined {
  const n = BY_ID.get(id);
  return n && { kind: 'hood', name: n.name, borough: n.borough, has: (other) => other === id };
}

/** Where a bubble sits: on its neighborhood, where the map names it. */
export function landmarkCenter(tier: BubbleTier, group: string): LatLng | undefined {
  return tierLandmarks(tier).find((l) => l.group === group)?.center;
}
