// What the pocket assistant knows about you: a compact snapshot of your map, sent with
// each question. Your own scores and comments carry your taste; your list says what
// you already want; friends' 8+ places are the best discoveries. Kept small on purpose.

import { neighborhoodById } from './neighborhoods.ts';
import type { LatLng, Person, Place, Thought, Visit } from './types.ts';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export type Snapshot = {
  now: string;
  looking_at: { neighborhood: string | null; lat: number; lng: number };
  been: { name: string; neighborhood: string; category: string; score: number | null; comment?: string; lat: number; lng: number }[];
  list: { name: string; neighborhood: string; category: string; lat: number; lng: number }[];
  friends: { name: string; favorites: { name: string; neighborhood: string; score: number; lat: number; lng: number }[] }[];
};

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;

export function localTime(d: Date): string {
  const h = d.getHours();
  const m = d.getMinutes().toString().padStart(2, '0');
  return `${DAYS[d.getDay()]} ${((h + 11) % 12) + 1}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

export function buildSnapshot(opts: {
  meId: string;
  people: Person[];
  places: Map<string, Place>;
  visits: Visit[];
  thoughts: Thought[];
  lookingAt: LatLng;
  neighborhood: string | null;
  now: Date;
  maxBeen?: number;
}): Snapshot {
  const { meId, people, places, visits, thoughts, lookingAt, neighborhood, now, maxBeen = 60 } = opts;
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

  const friends = people
    .filter((f) => f.id !== meId)
    .map((f) => ({
      name: f.name,
      favorites: visits
        .filter((v) => v.userId === f.id && v.status === 'been' && (v.score ?? 0) >= 8)
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
        .slice(0, 10)
        .flatMap((v) => {
          const p = places.get(v.placeId);
          return p ? [{ name: p.name, neighborhood: hood(p), score: v.score!, lat: r5(p.coord.latitude), lng: r5(p.coord.longitude) }] : [];
        }),
    }))
    .filter((f) => f.favorites.length > 0);

  return {
    now: localTime(now),
    looking_at: { neighborhood, lat: r5(lookingAt.latitude), lng: r5(lookingAt.longitude) },
    been,
    list,
    friends,
  };
}
