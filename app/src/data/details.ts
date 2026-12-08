// What a place is, for free (docs/PLACE_DATA.md): its type in a word or two ("Ramen", "Wine bar"),
// website, phone and Instagram from Foursquare's open directory, and hours, outdoor seating and
// diet tags from OpenStreetMap (© OpenStreetMap contributors). The `place_details` RPC matches
// any place by name and spot; it's public facts about places, so it's asked with the publishable
// key like search, in the demo too. Cached for the session.
import { useEffect, useState } from 'react';

import type { Category, LatLng } from '@/lib/types';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY;

export type PlaceDetails = {
  detail?: string;
  website?: string;
  tel?: string;
  instagram?: string;
  closed?: boolean;
  /** OpenStreetMap's opening_hours, read by lib/hours. */
  hours?: string;
  outdoor?: string;
  takeaway?: string;
  vegetarian?: string;
  vegan?: string;
  /** Whether anything came from OpenStreetMap (for the credit). */
  fromOsm: boolean;
  /** The directory place this matched (pois.id), for its card (data/summaries). */
  poiId?: string;
};

export type DetailsAsk = { key: string; name: string; coord: LatLng; category?: Category; poiId?: string };

type Row = {
  key: string;
  poi_id: string | null;
  detail: string | null;
  website: string | null;
  tel: string | null;
  instagram: string | null;
  closed: boolean | null;
  osm_id: string | null;
  hours: string | null;
  outdoor: string | null;
  takeaway: string | null;
  vegetarian: string | null;
  vegan: string | null;
};

const cache = new Map<string, PlaceDetails>();
const inFlight = new Map<string, Promise<void>>();
const clean = (s: string | null) => (s && s.trim() ? s.trim() : undefined);

async function fetchDetails(asks: DetailsAsk[]): Promise<void> {
  if (!URL || !KEY || asks.length === 0) return;
  const res = await fetch(`${URL}/rest/v1/rpc/place_details`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      p_items: asks.map((a) => ({ key: a.key, name: a.name, lat: a.coord.latitude, lng: a.coord.longitude, category: a.category, poi_id: a.poiId })),
    }),
  });
  if (!res.ok) return;
  const rows = (await res.json()) as Row[];
  for (const r of rows) {
    cache.set(r.key, {
      detail: clean(r.detail),
      website: clean(r.website),
      tel: clean(r.tel),
      instagram: clean(r.instagram),
      closed: !!r.closed,
      hours: clean(r.hours),
      outdoor: clean(r.outdoor),
      takeaway: clean(r.takeaway),
      vegetarian: clean(r.vegetarian),
      vegan: clean(r.vegan),
      fromOsm: !!r.osm_id,
      poiId: clean(r.poi_id),
    });
  }
  // Asked and found nothing: remember that too, so we don't ask again this session.
  for (const a of asks) if (!cache.has(a.key)) cache.set(a.key, { fromOsm: false });
}

/** Details for these places (as they arrive); missing keys are still loading or unknown. */
export function usePlaceDetails(asks: DetailsAsk[]): Map<string, PlaceDetails> {
  const [, bump] = useState(0);
  const keys = asks.map((a) => a.key).join('|');
  useEffect(() => {
    const need = asks.filter((a) => !cache.has(a.key) && !inFlight.has(a.key));
    // Someone else (the list, another card) may already be asking for some of these: wait for
    // their answer too, or this screen never redraws when it lands.
    const waiting = [...new Set(asks.filter((a) => !cache.has(a.key) && inFlight.has(a.key)).map((a) => inFlight.get(a.key)!))];
    if (need.length === 0 && waiting.length === 0) return;
    let live = true;
    let mine: Promise<void> = Promise.resolve();
    if (need.length) {
      // The RPC takes 60 at a time.
      const batches: DetailsAsk[][] = [];
      for (let i = 0; i < need.length; i += 60) batches.push(need.slice(i, i + 60));
      mine = Promise.all(batches.map((b) => fetchDetails(b).catch(() => undefined)))
        .then(() => undefined)
        .finally(() => {
          for (const a of need) inFlight.delete(a.key);
        });
      for (const a of need) inFlight.set(a.key, mine);
    }
    void Promise.all([mine, ...waiting]).finally(() => {
      if (live) bump((n) => n + 1);
    });
    return () => {
      live = false;
    };
    // `asks` is rebuilt every render; its keys are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);
  const out = new Map<string, PlaceDetails>();
  for (const a of asks) {
    const d = cache.get(a.key);
    if (d) out.set(a.key, d);
  }
  return out;
}
