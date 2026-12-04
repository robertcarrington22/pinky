// "You're at Lilia" on Home (proposal 4, Oct 20, 2026): open Pinky in a place and score it in two
// taps. The phone's position is read once, on the phone, never kept or shared; this picks which
// nearby place you're most likely in. Pure, so it's tested.
import type { Poi } from './poi.ts';
import type { Category } from './types.ts';

/** Kinds of places people go out to (a pharmacy next door is less likely what you mean). */
const OUTINGS: Category[] = ['food', 'bar', 'coffee', 'music', 'museum', 'park', 'view'];

/** Too rough a fix to tell one door from the next. */
export const MAX_ACCURACY_M = 60;

/**
 * The place you're probably in, or null when we can't tell: the fix is too rough, or nothing
 * is close enough. Places of a kind people go out to win ties with shops next door.
 */
export function placeYoureAt(pois: Poi[], accuracyM: number | null): Poi | null {
  if (accuracyM !== null && accuracyM > MAX_ACCURACY_M) return null;
  const reach = Math.max(30, Math.min(60, (accuracyM ?? 30) + 15));
  const weigh = (p: Poi) => p.distanceM * (OUTINGS.includes(p.category) ? 1 : 1.8);
  const near = pois.filter((p) => p.distanceM <= reach).sort((a, b) => weigh(a) - weigh(b));
  return near[0] ?? null;
}
