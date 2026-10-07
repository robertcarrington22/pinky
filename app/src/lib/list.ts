// Your list: places you want to try, and the ones you've checked off.

import { distanceM } from './geo.ts';
import type { LatLng, Place, Visit } from './types.ts';

export type ListSort = 'nearest' | 'recent';

export type ListEntry = { place: Place; visit: Visit; distanceM: number | null };

export function listView(opts: {
  meId: string;
  visits: Visit[];
  places: Map<string, Place>;
  sort: ListSort;
  /** Where the map is looking, for "nearest". */
  from?: LatLng;
}): { toTry: ListEntry[]; done: ListEntry[] } {
  const { meId, visits, places, sort, from } = opts;
  const toTry: ListEntry[] = [];
  const done: ListEntry[] = [];
  for (const v of visits) {
    if (v.userId !== meId) continue;
    const place = places.get(v.placeId);
    if (!place) continue;
    const entry = { place, visit: v, distanceM: from ? distanceM(from, place.coord) : null };
    if (v.status === 'want') toTry.push(entry);
    else if (v.checkedOffOn) done.push(entry);
  }
  const recent = (a: string | null | undefined, b: string | null | undefined) => (b ?? '').localeCompare(a ?? '');
  toTry.sort((a, b) =>
    sort === 'nearest' && a.distanceM !== null && b.distanceM !== null
      ? a.distanceM - b.distanceM
      : recent(a.visit.listedOn, b.visit.listedOn),
  );
  done.sort((a, b) => recent(a.visit.checkedOffOn, b.visit.checkedOffOn));
  return { toTry, done };
}

/** "0.4 mi" / "1.2 mi": walking-scale distances in the unit New Yorkers use. */
export function formatMiles(m: number): string {
  const mi = m / 1609.34;
  return mi < 0.1 ? 'nearby' : `${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi`;
}
