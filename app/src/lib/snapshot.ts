// What Ask Pinky knows about you from your phone: a compact snapshot of your map, sent with
// each question. Your own scores, kinds and comments carry your taste; your list says what
// you already want. Friends aren't in it: the server reads them from the database under the
// app's own rules (who said yes, what they shared). Kept small on purpose.
//
// Where you are goes only when location is on, rounded to 3 decimals (~100 m), for that one
// answer: the server never stores or logs it.

import { neighborhoodById } from './neighborhoods.ts';
import type { LatLng, Place, Thought, Visit } from './types.ts';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export type Snapshot = {
  now: string;
  looking_at: { neighborhood: string | null; lat: number; lng: number };
  /** Your phone's location, ~100 m, only when you've allowed it. */
  here?: { lat: number; lng: number };
  been: { name: string; neighborhood: string; category: string; kind?: string; score: number | null; comment?: string; lat: number; lng: number }[];
  list: { name: string; neighborhood: string; category: string; lat: number; lng: number }[];
};

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
const r3 = (n: number) => Math.round(n * 1e3) / 1e3;

export function localTime(d: Date): string {
  const h = d.getHours();
  const m = d.getMinutes().toString().padStart(2, '0');
  return `${DAYS[d.getDay()]} ${((h + 11) % 12) + 1}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

export function buildSnapshot(opts: {
  meId: string;
  places: Map<string, Place>;
  visits: Visit[];
  thoughts: Thought[];
  lookingAt: LatLng;
  neighborhood: string | null;
  /** Where the phone is, when location permission is granted; otherwise null. */
  here?: LatLng | null;
  now: Date;
  maxBeen?: number;
}): Snapshot {
  const { meId, places, visits, thoughts, lookingAt, neighborhood, here, now, maxBeen = 60 } = opts;
  const hood = (p: Place) => neighborhoodById(p.neighborhoodId)?.name ?? '';
  const latest = new Map<string, Thought>();
  for (const t of thoughts) {
    if (t.userId !== meId) continue;
    const prev = latest.get(t.placeId);
    if (!prev || t.visitedOn > prev.visitedOn) latest.set(t.placeId, t);
  }

  const mine = visits.filter((v) => v.userId === meId);
  const been = mine
    .filter((v) => v.status === 'been')
    // Strongest opinions first (both ends teach taste), then most recent.
    .sort((a, b) => Math.abs((b.score ?? 5) - 5) - Math.abs((a.score ?? 5) - 5) || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, maxBeen)
    .flatMap((v) => {
      const p = places.get(v.placeId);
      if (!p) return [];
      const comment = latest.get(v.placeId)?.body;
      return [{
        name: p.name,
        neighborhood: hood(p),
        category: p.category,
        ...(p.kind && p.kind !== p.category ? { kind: p.kind } : {}),
        score: v.score,
        ...(comment ? { comment: comment.slice(0, 120) } : {}),
        lat: r5(p.coord.latitude),
        lng: r5(p.coord.longitude),
      }];
    });

  const list = mine
    .filter((v) => v.status === 'want')
    .flatMap((v) => {
      const p = places.get(v.placeId);
      return p ? [{ name: p.name, neighborhood: hood(p), category: p.category, lat: r5(p.coord.latitude), lng: r5(p.coord.longitude) }] : [];
    });

  return {
    now: localTime(now),
    looking_at: { neighborhood, lat: r5(lookingAt.latitude), lng: r5(lookingAt.longitude) },
    ...(here ? { here: { lat: r3(here.latitude), lng: r3(here.longitude) } } : {}),
    been,
    list,
  };
}
