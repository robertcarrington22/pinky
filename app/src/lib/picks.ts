// Friends' picks (Robert, Oct 19, 2026): the answer to "where should we go?" from people whose
// taste you trust. Places a friend gave 8 or more that you haven't been to yet (on your list
// counts: it's still a pick), nearest first. Pure, so it's tested; the map's picks lens and its
// sheet both read it.
import { distanceM } from './geo.ts';
import type { LatLng, Place, Visit } from './types.ts';

/** A friend's score from here up makes a place a pick. */
export const PICK_SCORE = 8;

export type FriendPick = {
  place: Place;
  /** The best friend score there. */
  best: number;
  /** Friends who gave it PICK_SCORE or more, best first. */
  lovers: { userId: string; score: number }[];
  /** Already on your list. */
  listed: boolean;
  /** From `from`, in meters (0 without a `from`). */
  distanceM: number;
};

export function friendsPicks(meId: string, visits: Visit[], places: Map<string, Place>, from?: LatLng | null, min = PICK_SCORE): FriendPick[] {
  const mine = new Map<string, Visit>();
  const lovers = new Map<string, { userId: string; score: number }[]>();
  for (const v of visits) {
    if (v.userId === meId) mine.set(v.placeId, v);
    else if (v.status === 'been' && v.score !== null && v.score >= min) {
      const arr = lovers.get(v.placeId);
      if (arr) arr.push({ userId: v.userId, score: v.score });
      else lovers.set(v.placeId, [{ userId: v.userId, score: v.score }]);
    }
  }
  const out: FriendPick[] = [];
  for (const [placeId, who] of lovers) {
    const place = places.get(placeId);
    const my = mine.get(placeId);
    if (!place || my?.status === 'been') continue;
    who.sort((a, b) => b.score - a.score);
    out.push({ place, best: who[0].score, lovers: who, listed: my?.status === 'want', distanceM: from ? distanceM(from, place.coord) : 0 });
  }
  // Nearest first; without a place to measure from, the most loved first.
  return out.sort((a, b) => a.distanceM - b.distanceM || b.lovers.length - a.lovers.length || b.best - a.best || a.place.name.localeCompare(b.place.name));
}
