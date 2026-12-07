// Search any place in New York (the `search_pois` RPC over 213k Foursquare places):
// typo-tolerant, nearest first, from three letters. Results update as you type.
import { useEffect, useState } from 'react';

import { isKind } from '@/lib/kinds';
import { inNyc } from '@/lib/neighborhoods';
import { samePlace, type Poi } from '@/lib/poi';
import type { Category, LatLng } from '@/lib/types';
import { streetAddress } from '@/lib/address';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY;
const DEBOUNCE_MS = 180;
const cache = new Map<string, Poi[]>();

type Row = { id: string; name: string; category: Category; kind: string | null; lat: number; lng: number; address: string | null; distance_m: number };

async function searchCity(q: string, near: LatLng, signal: AbortSignal): Promise<Poi[]> {
  const key = `${q.toLowerCase()}|${near.latitude.toFixed(2)},${near.longitude.toFixed(2)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const res = await fetch(`${URL}/rest/v1/rpc/search_pois`, {
    method: 'POST',
    headers: { apikey: KEY!, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_q: q, p_lat: near.latitude, p_lng: near.longitude, p_limit: 12 }),
    signal,
  });
  if (!res.ok) return [];
  const rows = (await res.json()) as Row[];
  // New York only: the directory reaches into New Jersey and Westchester.
  const pois = rows.filter((r) => inNyc({ latitude: r.lat, longitude: r.lng })).map((r) => ({
    id: `fsq:${r.id}`,
    name: r.name,
    category: r.category,
    kind: isKind(r.kind) ? r.kind : undefined,
    coord: { latitude: r.lat, longitude: r.lng },
    address: streetAddress(r.address),
    distanceM: r.distance_m,
  }));
  cache.set(key, pois);
  return pois;
}

/** Live results for what's in the search box; [] under three letters. */
export function useCitySearch(query: string, near: LatLng): { results: Poi[]; loading: boolean } {
  const [results, setResults] = useState<Poi[]>([]);
  const [loading, setLoading] = useState(false);
  const q = query.trim();
  const enabled = !!URL && !!KEY && q.length >= 3;

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      searchCity(q, near, controller.signal)
        .then((r) => setResults(r))
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // `near` only matters to the nearest-first order; don't refire on every pan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, enabled]);

  return { results: enabled ? results : [], loading: enabled && loading };
}

/** Drop city results that are already one of your places (lib/poi samePlace). */
export function withoutMine<T extends Poi>(results: T[], mine: { name: string; coord: LatLng }[]): T[] {
  return results.filter((r) => !mine.some((m) => samePlace(m, r)));
}
