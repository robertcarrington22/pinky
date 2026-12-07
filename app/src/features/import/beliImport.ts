// Import from Beli, the phone half (lib/beli.ts has the reading rules). Pick one or more screen
// recordings of a Beli list; Apple's text recognition reads them on the phone
// (modules/screen-text); the rows go to `match_pois` (names, neighborhoods and nothing else) to
// find each place in the directory; `import_visits` puts the chosen ones on your map without
// visit dates, so friends don't see 400 places "this week". The video never leaves the phone.
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import { LIVE, SUPABASE_KEY, SUPABASE_URL } from '@/data/live/config';
import { api } from '@/data/store';
import { stitch, sureness, whereIs, type BeliRow, type Candidate, type Frame, type Sureness } from '@/lib/beli';
import { CITY } from '@/lib/city';
import { isKind } from '@/lib/kinds';
import type { Poi } from '@/lib/poi';
import type { Category } from '@/lib/types';
import { streetAddress } from '@/lib/address';

type Native = {
  readVideo(uri: string, perSecond: number): Promise<Frame[]>;
  cancel(): void;
  addListener(event: 'onProgress', fn: (e: { done: number; total: number }) => void): { remove(): void };
};

const native = Platform.OS === 'ios' ? requireOptionalNativeModule<Native>('ScreenText') : null;

/** This build can read a recording (iPhone, with the module). */
export const canImportBeli = !!native;

/** Frames a second: enough to see every row of a steady scroll (a screen a second). */
const PER_SECOND = 4;

/** Pick screen recordings from Photos (no library permission needed: the system picker). */
export async function pickRecordings(): Promise<string[]> {
  const Picker = await import('expo-image-picker');
  const res = await Picker.launchImageLibraryAsync({ mediaTypes: ['videos'], allowsMultipleSelection: true, selectionLimit: 5, quality: 1 });
  if (res.canceled) return [];
  return res.assets.map((a) => a.uri);
}

/** Read the recordings' frames into Beli rows. Progress is 0–1 across all of them. */
export async function readRecordings(uris: string[], onProgress: (p: number) => void): Promise<BeliRow[]> {
  if (!native) throw new Error('unavailable');
  const frames: Frame[] = [];
  for (let k = 0; k < uris.length; k++) {
    const sub = native.addListener('onProgress', (e) => onProgress((k + (e.total ? e.done / e.total : 0)) / uris.length));
    try {
      frames.push(...(await native.readVideo(uris[k], PER_SECOND)));
    } finally {
      sub.remove();
    }
  }
  onProgress(1);
  return stitch(frames);
}

export const stopReading = () => native?.cancel();

export type Match = {
  row: BeliRow;
  /** Outside New York: not on Pinky yet. */
  outside: boolean;
  poi: (Poi & { placeId?: string }) | null;
  sure: Sureness;
};

type MatchRow = { i: number; id: string; name: string; category: Category; kind: string | null; lat: number; lng: number; address: string | null; place_id: string | null; similarity: number; distance_m: number };

async function matchChunk(rows: { i: number; name: string; lat: number; lng: number; radius_m: number }[]): Promise<MatchRow[]> {
  const ask = () =>
    fetch(`${SUPABASE_URL}/rest/v1/rpc/match_pois`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_rows: rows }),
    }).then((r) => {
      if (!r.ok) throw new Error(`match ${r.status}`);
      return r.json() as Promise<MatchRow[]>;
    });
  // One more try: a cold database can run out of time once.
  return ask().catch(ask);
}

/** Find each row's place in the directory, a few dozen at a time. */
export async function matchRows(rows: BeliRow[], onProgress: (p: number) => void): Promise<Match[]> {
  const out: Match[] = rows.map((row) => ({ row, outside: false, poi: null, sure: 'none' }));
  const asks: { i: number; name: string; lat: number; lng: number; radius_m: number }[] = [];
  rows.forEach((row, i) => {
    const where = whereIs(row.area, CITY.center);
    if (!where.inCity) out[i].outside = true;
    else asks.push({ i, name: row.name, lat: where.center.latitude, lng: where.center.longitude, radius_m: where.radiusM });
  });
  if (!SUPABASE_URL || !SUPABASE_KEY) return out;
  // ~70 ms a name on the server: twenty stays well inside the anonymous time limit.
  const SIZE = 20;
  const chunks: (typeof asks)[] = [];
  for (let k = 0; k < asks.length; k += SIZE) chunks.push(asks.slice(k, k + SIZE));
  let done = 0;
  // Three at a time: quick, and gentle on a small database.
  for (let k = 0; k < chunks.length; k += 3) {
    const got = await Promise.all(chunks.slice(k, k + 3).map((c) => matchChunk(c).catch(() => [] as MatchRow[])));
    for (const list of got) {
      for (const m of list) {
        const target = out[m.i];
        if (!target) continue;
        const c: Candidate = { name: m.name, category: m.category, similarity: m.similarity, distanceM: m.distance_m };
        target.sure = sureness(target.row.name, c);
        target.poi = {
          id: `fsq:${m.id}`,
          name: m.name,
          category: m.category,
          kind: isKind(m.kind) ? m.kind : undefined,
          coord: { latitude: m.lat, longitude: m.lng },
          address: streetAddress(m.address),
          distanceM: m.distance_m,
          placeId: m.place_id ?? undefined,
        };
      }
    }
    done += Math.min(3, chunks.length - k);
    onProgress(done / Math.max(1, chunks.length));
  }
  for (const m of out) if (m.sure === 'none') m.poi = null;
  return out;
}

/**
 * Put the chosen matches on your map: a Been list with Beli's scores, a Want to Try list on your
 * list. Live: `import_visits` (needs a connection), then a refresh. Returns how many were added
 * (places already on your map are left as they are).
 */
export async function saveMatches(chosen: Match[], want: boolean): Promise<number> {
  const items = chosen.filter((m) => m.poi);
  if (!LIVE) {
    return api.importLocal(
      items.map((m) => ({ name: m.poi!.name, category: m.poi!.category, kind: m.poi!.kind, coord: m.poi!.coord, address: m.poi!.address, placeId: m.poi!.placeId, score: want ? null : m.row.score })),
    );
  }
  const { supabase } = await import('@/data/live/client');
  const { refresh } = await import('@/data/live/sync');
  let added = 0;
  for (let k = 0; k < items.length; k += 400) {
    const rows = items.slice(k, k + 400).map((m) => ({ poi_id: m.poi!.id.replace(/^fsq:/, ''), score: want ? null : m.row.score }));
    const { data, error } = await supabase.rpc('import_visits', { p_rows: rows });
    if (error) throw new Error(error.message);
    added += ((data ?? []) as { added: boolean }[]).filter((r) => r.added).length;
  }
  await refresh().catch(() => undefined);
  return added;
}
