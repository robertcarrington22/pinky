// "Ask Sam about Flushing": the friend who knows a neighborhood or a kind of place best, from
// the places they've been (and loved) that fit. Only places their map shows you, so never a
// Just me place (the server leaves those out). Pure, so it's tested.
import type { Visit } from './types.ts';

export type Expert = { personId: string; count: number; loved: number };

/** The friend with the most 8+ places that fit (then the most places), with at least `min`. */
export function whoKnows(visits: Visit[], meId: string, fits: (placeId: string) => boolean, min = 3): Expert | null {
  const by = new Map<string, Expert>();
  for (const v of visits) {
    if (v.userId === meId || v.status !== 'been' || v.onlyMe || !fits(v.placeId)) continue;
    const e = by.get(v.userId) ?? { personId: v.userId, count: 0, loved: 0 };
    e.count += 1;
    if (v.score !== null && v.score >= 8) e.loved += 1;
    by.set(v.userId, e);
  }
  const best = [...by.values()].filter((e) => e.count >= min).sort((a, b) => b.loved - a.loved || b.count - a.count || a.personId.localeCompare(b.personId))[0];
  return best ?? null;
}

/** "8 places here, 6 of them 8+" / "3 ramen places, all 8+". */
export function expertLine(e: Expert, what: string): string {
  const places = `${e.count} ${what}`;
  if (e.loved === 0) return places;
  if (e.loved === e.count) return `${places}, ${e.count === 2 ? 'both' : 'all'} 8+`;
  return `${places}, ${e.loved} of them 8+`;
}
