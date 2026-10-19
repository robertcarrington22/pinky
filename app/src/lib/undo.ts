// Undo instead of "Are you sure?": taking a place off your map keeps what was taken (the
// visit, your notes and photos for it) so one tap puts it all back. Pure, so it's tested.
import type { Thought, Visit } from './types.ts';

/** What a removal took: enough to put the place back exactly as it was. */
export type Taken = { placeId: string; visit: Visit | null; thoughts: Thought[] };

/** Your visit and notes for a place, taken out; friends' are never touched. */
export function takePlace(meId: string, placeId: string, visits: Visit[], thoughts: Thought[]): { visits: Visit[]; thoughts: Thought[]; taken: Taken } {
  const mine = (x: { userId: string; placeId: string }) => x.userId === meId && x.placeId === placeId;
  return {
    visits: visits.filter((v) => !mine(v)),
    thoughts: thoughts.filter((t) => !mine(t)),
    taken: { placeId, visit: visits.find(mine) ?? null, thoughts: thoughts.filter(mine) },
  };
}

/**
 * Put a removal back. Anything you did to the place since (added it again, scored it) wins
 * for the visit; notes come back unless they're already there.
 */
export function putBack(meId: string, taken: Taken, visits: Visit[], thoughts: Thought[]): { visits: Visit[]; thoughts: Thought[] } {
  const hasVisit = visits.some((v) => v.userId === meId && v.placeId === taken.placeId);
  const ids = new Set(thoughts.map((t) => t.id));
  return {
    visits: taken.visit && !hasVisit ? [...visits, taken.visit] : visits,
    thoughts: [...thoughts, ...taken.thoughts.filter((t) => !ids.has(t.id))],
  };
}
