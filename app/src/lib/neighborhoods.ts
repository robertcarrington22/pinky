// Which neighborhood is this? Point-in-polygon over the names New Yorkers use
// ("Little Italy", "Nolita", "Two Bridges"), built by scripts/neighborhoods/build.py
// from NYC's 2020 NTAs + OpenStreetMap neighbourhood names. Works offline. The
// database tags places from the same shapes (supabase/seed/neighborhoods.sql).

import { distanceM } from './geo.ts';
import { NEIGHBORHOOD_ROWS } from './neighborhoods.data.ts';
import type { LatLng, Neighborhood } from './types.ts';

type Cell = Neighborhood & { rings: number[][]; bbox: [number, number, number, number] };

const CELLS: Cell[] = NEIGHBORHOOD_ROWS.map(([id, name, borough, lat, lng, rings]) => {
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
    rings,
    bbox: [minX, minY, maxX, maxY],
  };
});

export const NEIGHBORHOODS: Neighborhood[] = CELLS;

const BY_ID = new Map(CELLS.map((c) => [c.id, c]));

export function neighborhoodById(id: string): Neighborhood | undefined {
  return BY_ID.get(id);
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
