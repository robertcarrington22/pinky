// Auto check-in for Your list: the phone watches list places; staying ~10 minutes
// pins the place. Pure decisions here, so they're unit-tested; the OS plumbing is in
// features/autopin. Only the visit is ever recorded, never a route.

import { distanceM } from './geo.ts';
import type { LatLng, Place } from './types.ts';

/** iOS lets one app monitor at most 20 regions. */
export const MAX_REGIONS = 20;
/** Region radius: small enough to mean "at the place", big enough for GPS in Manhattan. */
export const REGION_M = 75;
/** How long you have to stay before it counts (a walk past the door doesn't). */
export const DWELL_MS = 10 * 60 * 1000;

export type Pending = { placeId: string; enteredAt: number; notificationId?: string };

/** The list places to watch: the nearest ones to where you are. */
export function regionsToWatch(listPlaces: Place[], from: LatLng | null) {
  const sorted = from ? [...listPlaces].sort((a, b) => distanceM(from, a.coord) - distanceM(from, b.coord)) : listPlaces;
  return sorted.slice(0, MAX_REGIONS).map((p) => ({
    identifier: p.id,
    latitude: p.coord.latitude,
    longitude: p.coord.longitude,
    radius: REGION_M,
    notifyOnEnter: true,
    notifyOnExit: true,
  }));
}

export type Decision =
  | { kind: 'start'; pending: Pending } // entered: start the clock, schedule the nudge
  | { kind: 'arrive'; placeId: string } // stayed long enough: pin it
  | { kind: 'cancel'; pending: Pending } // left too soon: forget it
  | { kind: 'ignore' };

export function onRegionEvent(
  event: 'enter' | 'exit',
  placeId: string,
  pending: Pending | undefined,
  now: number,
): Decision {
  if (event === 'enter') {
    // Re-entering while already counting keeps the original clock.
    return pending ? { kind: 'ignore' } : { kind: 'start', pending: { placeId, enteredAt: now } };
  }
  if (!pending) return { kind: 'ignore' };
  return now - pending.enteredAt >= DWELL_MS ? { kind: 'arrive', placeId } : { kind: 'cancel', pending };
}

/** When the app wakes: anything you've been at long enough counts, even if you haven't left. */
export function dueArrivals(pending: Pending[], now: number): string[] {
  return pending.filter((p) => now - p.enteredAt >= DWELL_MS).map((p) => p.placeId);
}
