// What goes on the map under each lens. Pure, so it is unit-tested and shared by
// the native and web map renderers.

import { friendsPicks } from './picks.ts';
import { labelPriority } from './score.ts';
import type { Lens, MarkerRole, Place, Visit } from './types.ts';

export type MapItem = {
  place: Place;
  role: MarkerRole;
  myScore: number | null;
  /** The other person's score (person lens) or the best friend score (friends lens). */
  theirScore: number | null;
  /** Friends who've been, for the face stack on the Friends lens. */
  friendIds: string[];
  rank?: number;
  priority: number;
};

export type LensInput = {
  meId: string;
  places: Map<string, Place>;
  visits: Visit[];
  /** Ranked place ids for the NYC lens, best first. */
  ranking?: string[];
};

export function itemsForLens(lens: Lens, input: LensInput): MapItem[] {
  const { meId, places, visits } = input;
  const mine = new Map<string, Visit>();
  const byPlace = new Map<string, Visit[]>();
  for (const v of visits) {
    if (v.userId === meId) mine.set(v.placeId, v);
    else if (v.status === 'been') {
      const arr = byPlace.get(v.placeId);
      if (arr) arr.push(v);
      else byPlace.set(v.placeId, [v]);
    }
  }
  const out: MapItem[] = [];
  const push = (placeId: string, item: Omit<MapItem, 'place'>) => {
    const place = places.get(placeId);
    if (place) out.push({ place, ...item });
  };

  if (lens.kind === 'me') {
    for (const v of mine.values()) {
      const want = v.status === 'want';
      push(v.placeId, {
        role: want ? 'want' : 'mine',
        myScore: v.score,
        theirScore: null,
        friendIds: [],
        // Auto-pinned but not scored yet: keep its name up so you notice it.
        priority: !want && v.score === null ? 75 : labelPriority({ score: want ? null : v.score }),
      });
    }
    return out;
  }

  if (lens.kind === 'person' || lens.kind === 'friends') {
    const seen = new Set<string>();
    for (const [placeId, others] of byPlace) {
      const relevant = lens.kind === 'person' ? others.filter((o) => o.userId === lens.id) : others;
      if (relevant.length === 0) continue;
      seen.add(placeId);
      const my = mine.get(placeId);
      const been = my?.status === 'been';
      const best = Math.max(...relevant.map((o) => o.score ?? 0));
      const loved = relevant.filter((o) => (o.score ?? 0) >= 8).length;
      // On the Friends lens a place is the hero when 3+ friends love it.
      const hero = lens.kind === 'person' ? been : loved >= 3 || (been && loved >= 1);
      push(placeId, {
        role: hero ? 'both' : 'theirs',
        myScore: been ? (my?.score ?? null) : null,
        theirScore: lens.kind === 'person' ? (relevant[0].score ?? null) : best,
        friendIds: relevant.map((o) => o.userId),
        priority: labelPriority({ score: best, shared: hero }),
      });
    }
    for (const v of mine.values()) {
      if (seen.has(v.placeId) || v.status !== 'been') continue;
      push(v.placeId, { role: 'context', myScore: v.score, theirScore: null, friendIds: [], priority: 10 });
    }
    return out;
  }

  // Friends' picks: what friends loved that you haven't been to, in their best score's heat;
  // your own places stay as quiet context.
  if (lens.kind === 'picks') {
    const picked = new Set<string>();
    for (const pk of friendsPicks(meId, visits, places)) {
      picked.add(pk.place.id);
      out.push({
        place: pk.place,
        role: 'theirs',
        myScore: null,
        theirScore: pk.best,
        friendIds: pk.lovers.map((l) => l.userId),
        priority: labelPriority({ score: pk.best }),
      });
    }
    for (const v of mine.values()) {
      if (picked.has(v.placeId) || v.status !== 'been') continue;
      push(v.placeId, { role: 'context', myScore: v.score, theirScore: null, friendIds: [], priority: 10 });
    }
    return out;
  }

  // NYC: top places citywide; your own places stay as quiet context.
  const ranking = input.ranking ?? [];
  const ranked = new Set(ranking);
  ranking.forEach((placeId, i) => {
    const my = mine.get(placeId);
    push(placeId, {
      role: 'rank',
      myScore: my?.status === 'been' ? my.score : null,
      theirScore: null,
      friendIds: [],
      rank: i + 1,
      priority: labelPriority({ score: null, rank: i + 1 }),
    });
  });
  for (const v of mine.values()) {
    if (ranked.has(v.placeId) || v.status !== 'been') continue;
    push(v.placeId, { role: 'context', myScore: v.score, theirScore: null, friendIds: [], priority: 10 });
  }
  return out;
}

/** Scores as a placeId→score map for one person (been only). */
export function scoresFor(userId: string, visits: Visit[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const v of visits) if (v.userId === userId && v.status === 'been' && v.score !== null) m.set(v.placeId, v.score);
  return m;
}
