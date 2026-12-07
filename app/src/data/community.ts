// What Pinky learned from everyone, read for the screens (lib/insights; migration *_community.sql):
// the nightly line for a place, photos people shared with everyone, and Trending on Pinky. Live,
// from the server's aggregate functions (three people or more, never Just me, never a name);
// the demo works the same math out from its own data. Cached for the session.
import { useEffect, useMemo, useState } from 'react';

import { getState, useStore } from '@/data/store';
import { mockInsights, mockTrending, type Insights } from '@/lib/insights';
import type { LatLng, Place } from '@/lib/types';

import { LIVE } from './live/config';
import { supabase } from './live/client';
import { streetAddress } from '@/lib/address';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY;
const today = () => new Date().toISOString().slice(0, 10);

const insightCache = new Map<string, Insights | null>();

async function rpc<T>(fn: string, body: object): Promise<T | null> {
  if (!URL || !KEY) return null;
  const res = await fetch(`${URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);
  return res?.ok ? ((await res.json()) as T) : null;
}

/** The nightly line's numbers for one place (undefined while loading, null when there's none). */
export function usePlaceInsights(placeId: string | undefined): Insights | null | undefined {
  const visits = useStore((s) => s.visits);
  const thoughts = useStore((s) => s.thoughts);
  const [, bump] = useState(0);
  const demo = useMemo(() => (!LIVE && placeId ? mockInsights(placeId, visits, thoughts, today()) : undefined), [placeId, visits, thoughts]);
  useEffect(() => {
    if (!LIVE || !placeId || insightCache.has(placeId)) return;
    let live = true;
    type Row = { place_id: string; people: number; price_level: number | null; good_for: string[]; public_photos: number; trending: boolean; closed_reports: number };
    rpc<Row[]>('place_insights', { p_ids: [placeId] }).then((rows) => {
      const r = rows?.[0];
      insightCache.set(
        placeId,
        r ? { people: r.people, priceLevel: r.price_level, goodFor: r.good_for ?? [], publicPhotos: r.public_photos, trending: r.trending, closedReports: r.closed_reports } : null,
      );
      if (live) bump((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [placeId]);
  if (!placeId) return null;
  return LIVE ? insightCache.get(placeId) : demo;
}

export type CommunityPhoto = { path: string; uri: string; week: string };
const photoCache = new Map<string, CommunityPhoto[]>();

/** Photos people shared with everyone at a place (not yours), newest first, without names. */
export function usePlacePhotos(placeId: string | undefined): CommunityPhoto[] {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!LIVE || !placeId || photoCache.has(placeId)) return;
    let live = true;
    (async () => {
      const { data } = await supabase.rpc('place_photos', { p_place: placeId, p_limit: 12 });
      const me = getState().meId;
      const rows = ((data ?? []) as { photo_path: string; week: string }[]).filter((r) => !r.photo_path.startsWith(`${me}/`));
      const signed = rows.length ? await supabase.storage.from('photos').createSignedUrls(rows.map((r) => r.photo_path), 60 * 60 * 24) : { data: [] };
      const links = new Map((signed.data ?? []).filter((x) => x.path && x.signedUrl).map((x) => [x.path!, x.signedUrl]));
      photoCache.set(placeId, rows.filter((r) => links.has(r.photo_path)).map((r) => ({ path: r.photo_path, uri: links.get(r.photo_path)!, week: r.week })));
      if (live) bump((n) => n + 1);
    })().catch(() => photoCache.set(placeId, []));
    return () => {
      live = false;
    };
  }, [placeId]);
  return (placeId && photoCache.get(placeId)) || [];
}

/** Forget a photo you just reported, so it leaves the card right away. */
export function dropCommunityPhoto(placeId: string, path: string) {
  const list = photoCache.get(placeId);
  if (list) photoCache.set(placeId, list.filter((x) => x.path !== path));
}

export type TrendingPlace = { place: Place; people: number };
let trendingCache: { key: string; list: TrendingPlace[] } | null = null;

/** Trending on Pinky near a spot: what three or more people added or went to in two weeks. */
export function useTrending(near: LatLng): TrendingPlace[] {
  const visits = useStore((s) => s.visits);
  const places = useStore((s) => s.places);
  const [, bump] = useState(0);
  const key = `${near.latitude.toFixed(2)},${near.longitude.toFixed(2)}`;
  const demo = useMemo(() => (!LIVE ? mockTrending(visits, places, today()) : []), [visits, places]);
  useEffect(() => {
    if (!LIVE || trendingCache?.key === key) return;
    let live = true;
    type Row = { id: string; name: string; category: Place['category']; kind: string | null; address: string | null; lat: number; lng: number; people: number };
    rpc<Row[]>('trending_places', { p_lat: near.latitude, p_lng: near.longitude, p_limit: 10 }).then((rows) => {
      const known = getState().places;
      const list = (rows ?? []).map((r) => ({
        place: known.get(r.id) ?? ({ id: r.id, name: r.name, category: r.category, coord: { latitude: r.lat, longitude: r.lng }, address: streetAddress(r.address), neighborhoodId: 'unknown' } as Place),
        people: r.people,
      }));
      trendingCache = { key, list };
      if (live) bump((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [key, near.latitude, near.longitude]);
  return LIVE ? (trendingCache?.key === key ? trendingCache.list : []) : demo;
}
