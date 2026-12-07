// The city half of the smarter search (lib/query reads the words; `search_directory` finds the
// places): a kind of place, near a spot, maybe with a name, nearest first, with each result's
// type and OpenStreetMap hours. Public facts, asked with the publishable key like citySearch.
import { useEffect, useState } from 'react';

import { isKind } from '@/lib/kinds';
import type { Poi } from '@/lib/poi';
import type { QueryType } from '@/lib/query';
import type { Category, LatLng } from '@/lib/types';
import { streetAddress } from '@/lib/address';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY;

export type DirectoryHit = Poi & { detail?: string; hours?: string; outdoor?: string };

type Row = { id: string; name: string; category: Category; kind: string | null; lat: number; lng: number; address: string | null; distance_m: number; detail: string | null; hours: string | null; outdoor: string | null };

export type DirectoryAsk = { text: string; type?: QueryType; near: LatLng; radiusM: number };

const cache = new Map<string, DirectoryHit[]>();

export function useDirectorySearch(ask: DirectoryAsk | null): { results: DirectoryHit[]; loading: boolean } {
  const [results, setResults] = useState<DirectoryHit[]>([]);
  const [loading, setLoading] = useState(false);
  // A broad kind ("bars", "museums") is its category alone; a specific one names its types.
  const body = ask
    ? {
        p_lat: ask.near.latitude,
        p_lng: ask.near.longitude,
        p_text: ask.text || null,
        p_details: ask.type && ask.type.details.length ? ask.type.details : null,
        p_words: ask.type && ask.type.details.length && ask.type.words.length ? ask.type.words : null,
        p_category: ask.type?.category ?? null,
        p_radius_m: ask.radiusM,
        p_limit: 30,
      }
    : null;
  const key = body ? JSON.stringify({ ...body, p_lat: body.p_lat.toFixed(3), p_lng: body.p_lng.toFixed(3) }) : '';
  const enabled = !!URL && !!KEY && !!body && (!!body.p_details || !!body.p_category || (body.p_text?.length ?? 0) >= 3);

  useEffect(() => {
    if (!enabled || !body || cache.has(key)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      // One more try when it fails (a cold database can run out of time once), and a failure is
      // never kept as "nothing here", so the same search asks again later.
      const ask = () =>
        fetch(`${URL}/rest/v1/rpc/search_directory`, {
          method: 'POST',
          headers: { apikey: KEY!, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        }).then((r) => {
          if (!r.ok) throw new Error(`search ${r.status}`);
          return r.json() as Promise<Row[]>;
        });
      ask()
        .catch((e: unknown) => {
          if (controller.signal.aborted) throw e;
          return ask();
        })
        .then((rows) => {
          const hits = rows.map((r) => ({
            id: `fsq:${r.id}`,
            name: r.name,
            category: r.category,
            kind: isKind(r.kind) ? r.kind : undefined,
            coord: { latitude: r.lat, longitude: r.lng },
            address: streetAddress(r.address),
            distanceM: r.distance_m,
            detail: r.detail ?? undefined,
            hours: r.hours ?? undefined,
            outdoor: r.outdoor ?? undefined,
          }));
          cache.set(key, hits);
          setResults(hits);
        })
        .catch(() => undefined)
        .finally(() => setLoading(false));
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // The key is the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  return { results: enabled ? (cache.get(key) ?? results) : [], loading: enabled && !cache.has(key) && loading };
}
