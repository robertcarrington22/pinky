// POI directory for "What's here?". First choice: our own `nearby_pois` RPC over the
// Foursquare Open Source Places NYC extract (242k places, ~100 ft first). Fallback when
// it can't be reached or isn't configured: OpenStreetMap via the public Overpass API.
// Only the pressed coordinate is sent.

import { isKind } from '@/lib/kinds';
import { NEAR_M, WIDE_M, classifyOsm, type Poi } from '@/lib/poi';
import type { Category, LatLng } from '@/lib/types';
import { streetAddress } from '@/lib/address';

type DirectoryPoi = Omit<Poi, 'distanceM'>;

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY;

// The public instances rate-limit and sometimes answer with an XML error page; try the next one.
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const cache = new Map<string, DirectoryPoi[]>();

/**
 * null when no directory could be reached (offline, rate-limited); [] when it's just quiet here.
 * `reachM` is how far the press reaches (lib/poi holdReachM): wider when you hold from further out.
 */
export async function fetchDirectoryPois(at: LatLng, reachM = NEAR_M): Promise<DirectoryPoi[] | null> {
  const reach = Math.round(reachM);
  // ~10 m grid so a re-press nearby reuses the answer.
  const k = `${at.latitude.toFixed(4)},${at.longitude.toFixed(4)},${reach}`;
  const hit = cache.get(k);
  if (hit) return hit;
  const pois = (await fromPlaces(at, reach)) ?? (await fromOverpass(at, Math.max(WIDE_M, reach)));
  if (pois) cache.set(k, pois);
  return pois;
}

type RpcRow = { id: string; place_id: string | null; name: string; category: Category; kind: string | null; lat: number; lng: number; address: string | null; tier?: number | null };

async function fromPlaces(at: LatLng, reachM: number): Promise<DirectoryPoi[] | null> {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  const res = await timed(`${SUPABASE_URL}/rest/v1/rpc/nearby_pois`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_lat: at.latitude, p_lng: at.longitude, radius_m: reachM }),
  });
  if (!res) return null;
  const rows = (await res.json()) as RpcRow[];
  // place_id refers to the live database; in mock mode the local store has its own ids,
  // so the directory row is matched to a known place by name instead (see mergeNearby).
  return rows.map((r) => ({
    id: `fsq:${r.id}`,
    name: r.name,
    category: r.category,
    kind: isKind(r.kind) ? r.kind : undefined,
    coord: { latitude: r.lat, longitude: r.lng },
    address: streetAddress(r.address),
    tier: r.tier ?? undefined,
  }));
}

type OsmElement = {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

async function fromOverpass(at: LatLng, radiusM = WIDE_M): Promise<DirectoryPoi[] | null> {
  const around = `(around:${radiusM},${at.latitude},${at.longitude})`;
  const q = `[out:json][timeout:6];(nwr${around}["name"]["amenity"];nwr${around}["name"]["shop"];nwr${around}["name"]["tourism"];nwr${around}["name"]["leisure"];);out center 40;`;
  for (const endpoint of OVERPASS) {
    const res = await timed(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(q)}`,
    });
    if (!res) continue;
    try {
      return toPois(((await res.json()) as { elements: OsmElement[] }).elements);
    } catch {
      continue; // XML error page instead of JSON
    }
  }
  return null; // Offline or every instance busy.
}

async function timed(url: string, init: RequestInit, ms = 6000): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    return res.ok ? res : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function toPois(elements: OsmElement[]): DirectoryPoi[] {
  const pois: DirectoryPoi[] = [];
  for (const el of elements) {
    const tags = el.tags ?? {};
    const got = classifyOsm(tags);
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (!got || !tags.name || lat === undefined || lon === undefined) continue;
    const address = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ') || undefined;
    pois.push({ id: `osm:${el.type}/${el.id}`, name: tags.name, category: got.category, kind: got.kind, coord: { latitude: lat, longitude: lon }, address });
  }
  return pois;
}
