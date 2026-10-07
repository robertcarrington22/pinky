// Mock/dev POI directory: OpenStreetMap via the public Overpass API.
// Fine for development; production uses the `nearby_pois` RPC over our own
// PostGIS copy of the Foursquare Open Source Places NYC extract (no third-party
// calls from the app, no quota). Only the pressed coordinate is sent.

import { categoryFromOsm, type Poi } from '@/lib/poi';
import type { LatLng } from '@/lib/types';

// The public instances rate-limit and sometimes answer with an XML error page; try the next one.
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const cache = new Map<string, Omit<Poi, 'distanceM'>[]>();

type OsmElement = {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

/** null when no directory could be reached (offline, rate-limited); [] when it's just quiet here. */
export async function fetchDirectoryPois(at: LatLng, radiusM = 120): Promise<Omit<Poi, 'distanceM'>[] | null> {
  // ~10 m grid so a re-press nearby reuses the answer.
  const k = `${at.latitude.toFixed(4)},${at.longitude.toFixed(4)}`;
  const hit = cache.get(k);
  if (hit) return hit;

  const around = `(around:${radiusM},${at.latitude},${at.longitude})`;
  const q = `[out:json][timeout:6];(nwr${around}["name"]["amenity"];nwr${around}["name"]["shop"];nwr${around}["name"]["tourism"];nwr${around}["name"]["leisure"];);out center 40;`;
  for (const endpoint of OVERPASS) {
    const elements = await query(endpoint, q);
    if (!elements) continue;
    const pois = toPois(elements);
    cache.set(k, pois);
    return pois;
  }
  return null; // Offline or every instance busy.
}

async function query(endpoint: string, q: string): Promise<OsmElement[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(q)}`,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return ((await res.json()) as { elements: OsmElement[] }).elements;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function toPois(elements: OsmElement[]): Omit<Poi, 'distanceM'>[] {
  const pois: Omit<Poi, 'distanceM'>[] = [];
  for (const el of elements) {
    const tags = el.tags ?? {};
    const category = categoryFromOsm(tags);
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (!category || !tags.name || lat === undefined || lon === undefined) continue;
    const address = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ') || undefined;
    pois.push({ id: `osm:${el.type}/${el.id}`, name: tags.name, category, coord: { latitude: lat, longitude: lon }, address });
  }
  return pois;
}
