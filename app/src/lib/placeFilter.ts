// Home's "Your places" filter (Robert, Dec 8, 2026: "simpler filter list. be intuitive"): one
// short dropdown over your own places. Been or To try, Open now, then Cuisine, Neighborhood,
// Your score, Price and Friends went. Several picks in one group widen it (Thai or Pizza);
// groups narrow each other. Every option shows how many places it would leave, counted with
// the other groups applied, and options that would leave none are hidden. Pure, so it's tested.
import type { Place, Visit } from './types.ts';

export type Status = 'been' | 'want';
export type Group = 'cuisine' | 'hood' | 'score' | 'price' | 'friends';
export type SortBy = 'newest' | 'best';

export type PlaceFilter = {
  status: Status;
  openNow: boolean;
  cuisine: string[];
  hood: string[];
  /** "9 and up": one at a time. Only for places you've been. */
  score: number | null;
  /** 1 ($) to 4 ($$$$), from what you said it cost. */
  price: number[];
  /** Friend ids: places at least one of them has been. */
  friends: string[];
};

export const NO_FILTER: PlaceFilter = { status: 'been', openNow: false, cuisine: [], hood: [], score: null, price: [], friends: [] };

/** One of your places, with what the filter reads. */
export type FilterRow = {
  place: Place;
  visit: Visit;
  /** In a word or two: "Thai", "Coffee", "Wine bar". */
  cuisine: string;
  /** Open right now; null when we don't know its hours. */
  open: boolean | null;
  /** Friends who've been, best score first. */
  friends: { id: string; score: number | null }[];
  /** When it joined your map: first visit, else when you listed it, else last change. */
  on: string;
};

export const SCORE_STEPS = [9, 8, 7] as const;
export const PRICE_LABELS = ['$', '$$', '$$$', '$$$$'] as const;

/** Your places as filter rows. `cuisineOf` and `openOf` come from place details (or a fallback). */
export function filterRows(
  meId: string,
  visits: Visit[],
  places: Map<string, Place>,
  cuisineOf: (place: Place) => string,
  openOf: (place: Place) => boolean | null,
): FilterRow[] {
  const friendsAt = new Map<string, { id: string; score: number | null }[]>();
  for (const v of visits) {
    if (v.userId === meId || v.status !== 'been') continue;
    const list = friendsAt.get(v.placeId) ?? [];
    list.push({ id: v.userId, score: v.score });
    friendsAt.set(v.placeId, list);
  }
  const rows: FilterRow[] = [];
  for (const v of visits) {
    if (v.userId !== meId) continue;
    const place = places.get(v.placeId);
    if (!place) continue;
    const friends = (friendsAt.get(v.placeId) ?? []).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    const on = (v.status === 'been' ? v.firstVisitedOn : v.listedOn) ?? v.firstVisitedOn ?? v.listedOn ?? v.updatedAt.slice(0, 10);
    rows.push({ place, visit: v, cuisine: cuisineOf(place), open: openOf(place), friends, on });
  }
  return rows;
}

/** Whether a group applies right now (Your score only means something for places you've been). */
export const groupApplies = (g: Group, f: PlaceFilter): boolean => g !== 'score' || f.status === 'been';

function passes(row: FilterRow, f: PlaceFilter, g: Group): boolean {
  if (!groupApplies(g, f)) return true;
  switch (g) {
    case 'cuisine':
      return !f.cuisine.length || f.cuisine.includes(row.cuisine);
    case 'hood':
      return !f.hood.length || f.hood.includes(row.place.neighborhoodId);
    case 'score':
      return f.score === null || (row.visit.score !== null && row.visit.score >= f.score);
    case 'price':
      return !f.price.length || (row.visit.priceLevel != null && f.price.includes(row.visit.priceLevel));
    case 'friends':
      return !f.friends.length || row.friends.some((x) => f.friends.includes(x.id));
  }
}

const GROUPS: Group[] = ['cuisine', 'hood', 'score', 'price', 'friends'];

/** Does this place pass the filter? `skip` leaves one group out (to count that group's options). */
export function matches(row: FilterRow, f: PlaceFilter, skip?: Group): boolean {
  if (row.visit.status !== f.status) return false;
  if (f.openNow && row.open !== true) return false;
  return GROUPS.every((g) => g === skip || passes(row, f, g));
}

export type Choice<T> = { value: T; count: number };

/**
 * The options for one group, each with how many places it would show given everything else
 * you've picked. None that would show nothing. Cuisine, neighborhood and friends go most
 * places first; score and price keep their natural order.
 */
export function choices(rows: FilterRow[], f: PlaceFilter, g: Group): Choice<string | number>[] {
  const base = rows.filter((r) => matches(r, f, g));
  const tally = new Map<string | number, number>();
  const add = (k: string | number) => tally.set(k, (tally.get(k) ?? 0) + 1);
  for (const r of base) {
    if (g === 'cuisine') add(r.cuisine);
    else if (g === 'hood') add(r.place.neighborhoodId);
    else if (g === 'price' && r.visit.priceLevel != null) add(r.visit.priceLevel);
    else if (g === 'friends') for (const x of new Set(r.friends.map((y) => y.id))) add(x);
    else if (g === 'score' && r.visit.score !== null) for (const s of SCORE_STEPS) if (r.visit.score >= s) add(s);
  }
  const out = [...tally.entries()].map(([value, count]) => ({ value, count }));
  if (g === 'score') return out.sort((a, b) => Number(b.value) - Number(a.value));
  if (g === 'price') return out.sort((a, b) => Number(a.value) - Number(b.value));
  return out.sort((a, b) => b.count - a.count || String(a.value).localeCompare(String(b.value)));
}

/** How many things you've set (To try counts: it's a choice you made). */
export function activeCount(f: PlaceFilter): number {
  return (
    (f.status === 'want' ? 1 : 0) +
    (f.openNow ? 1 : 0) +
    GROUPS.filter((g) => groupApplies(g, f) && (g === 'score' ? f.score !== null : (f[g] as unknown[]).length > 0)).length
  );
}

/** Turn one option on or off. Score is one at a time; the others add up. */
export function toggle(f: PlaceFilter, g: Group, value: string | number): PlaceFilter {
  if (g === 'score') return { ...f, score: f.score === value ? null : Number(value) };
  const cur = f[g] as (string | number)[];
  const next = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value];
  return { ...f, [g]: next };
}

/** Clear one group. */
export function clearGroup(f: PlaceFilter, g: Group): PlaceFilter {
  return { ...f, [g]: g === 'score' ? null : [] };
}

/**
 * The filtered places. Newest: most recent first. Best: your score for places you've been; for
 * To try, the best a friend gave it. Ties go newest first.
 */
export function filterPlaces(rows: FilterRow[], f: PlaceFilter, sort: SortBy): FilterRow[] {
  const shown = rows.filter((r) => matches(r, f));
  const best = (r: FilterRow) => (f.status === 'been' ? r.visit.score : (r.friends[0]?.score ?? null)) ?? -1;
  return shown.sort((a, b) => (sort === 'best' ? best(b) - best(a) : 0) || b.on.localeCompare(a.on) || a.place.name.localeCompare(b.place.name));
}
