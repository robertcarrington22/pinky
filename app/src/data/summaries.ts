// A place's summary for the card (lib/placeCard): what the scraper (scripts/enrich) found and
// checked about it, as its card QA wrote it, from public.poi_details (one card per directory
// place, loaded by scripts/enrich/upload_details.py). Public facts about places, readable with the
// publishable key like data/details, in the demo too. Cached for the session.
//
// A card's place reaches its directory row through place_details (data/details), which matches
// any place by name and spot and says which pois row it found: that id is the key here.
import { useEffect, useState } from 'react';

import { summaryFromCard, type PlaceSummary } from '@/lib/placeCard';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY;

// null: asked, and the directory has no card for it.
const cache = new Map<string, PlaceSummary | null>();
const inFlight = new Map<string, Promise<void>>();

async function fetchSummary(poiId: string): Promise<void> {
  if (!URL || !KEY) return;
  const res = await fetch(`${URL}/rest/v1/poi_details?select=card&poi_id=eq.${encodeURIComponent(poiId)}`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  if (!res.ok) return; // not remembered: ask again next time
  const rows = (await res.json()) as { card: unknown }[];
  cache.set(poiId, summaryFromCard(rows[0]?.card) ?? null);
}

/** The summary for this directory place (pois.id), once it arrives; undefined while loading or
 * when there isn't one (the card then closes up). */
export function usePlaceSummary(poiId: string | undefined): PlaceSummary | undefined {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!poiId || cache.has(poiId)) return;
    let live = true;
    let ask = inFlight.get(poiId);
    if (!ask) {
      ask = fetchSummary(poiId)
        .catch(() => undefined)
        .finally(() => inFlight.delete(poiId));
      inFlight.set(poiId, ask);
    }
    void ask.then(() => {
      if (live) bump((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [poiId]);
  return poiId ? (cache.get(poiId) ?? undefined) : undefined;
}
