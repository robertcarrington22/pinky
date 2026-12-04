// Your month in New York (proposal 4, Oct 21, 2026): on the first days of a month, a card for the
// one that just ended, and any month from the diary. New places, new neighborhoods, your best,
// what you checked off your list, how much you wrote, where you kept going back. Words and big
// numbers, never a chart. Just me places stay out: you might share the card. Pure, tested.
import type { Place, Thought, Visit } from './types.ts';

export type Recap = {
  /** "2026-10" */
  month: string;
  newPlaces: number;
  /** Neighborhoods you'd never been to before this month, in the order you got there. */
  newHoods: string[];
  best: { place: Place; score: number } | null;
  checkedOff: number;
  notes: number;
  /** A place you'd been before that you wrote about again this month, most often first. */
  back: { place: Place; times: number } | null;
};

const inMonth = (iso: string | null | undefined, month: string) => !!iso && iso.slice(0, 7) === month;

export function monthRecap(
  meId: string,
  visits: Visit[],
  thoughts: Thought[],
  places: Map<string, Place>,
  month: string,
  hoodName: (id: string) => string | undefined,
): Recap {
  const mine = visits.filter((v) => v.userId === meId && !v.onlyMe && places.has(v.placeId));
  const shown = new Set(mine.map((v) => v.placeId));
  const been = mine.filter((v) => v.status === 'been' && v.firstVisitedOn);
  const fresh = been.filter((v) => inMonth(v.firstVisitedOn, month)).sort((a, b) => a.firstVisitedOn!.localeCompare(b.firstVisitedOn!));

  const firstIn = new Map<string, string>();
  for (const v of been) {
    const h = places.get(v.placeId)!.neighborhoodId;
    const cur = firstIn.get(h);
    if (!cur || v.firstVisitedOn! < cur) firstIn.set(h, v.firstVisitedOn!);
  }
  const newHoods = [...firstIn.entries()]
    .filter(([, d]) => inMonth(d, month))
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id]) => hoodName(id))
    .filter((n): n is string => !!n);

  const scored = fresh.filter((v) => v.score !== null).sort((a, b) => b.score! - a.score! || b.firstVisitedOn!.localeCompare(a.firstVisitedOn!));
  const best = scored[0] ? { place: places.get(scored[0].placeId)!, score: scored[0].score! } : null;

  const myNotes = thoughts.filter((t) => t.userId === meId && shown.has(t.placeId) && inMonth(t.visitedOn, month));
  const freshIds = new Set(fresh.map((v) => v.placeId));
  const againCount = new Map<string, number>();
  for (const t of myNotes) if (!freshIds.has(t.placeId)) againCount.set(t.placeId, (againCount.get(t.placeId) ?? 0) + 1);
  const top = [...againCount.entries()].sort((a, b) => b[1] - a[1])[0];

  return {
    month,
    newPlaces: fresh.length,
    newHoods,
    best,
    checkedOff: mine.filter((v) => inMonth(v.checkedOffOn, month)).length,
    notes: myNotes.length,
    back: top ? { place: places.get(top[0])!, times: top[1] } : null,
  };
}

/** The month before this date's: "2026-09" on Oct 3. */
export function lastMonth(today: string): string {
  const [y, m] = today.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** Home shows last month's card in the first week of a month, when there's something in it. */
export function showRecapCard(today: string, r: Recap): boolean {
  return Number(today.slice(8, 10)) <= 7 && r.newPlaces > 0;
}
