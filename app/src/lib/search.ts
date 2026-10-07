// "Search places & thoughts": typing "red booth" finds the bar you wrote it about.

import type { Category, Place, Thought } from './types.ts';

export type SearchHit = {
  placeId: string;
  /** 'name' when the place name matched, otherwise the thought that matched. */
  via: 'name' | 'thought';
  snippet?: { before: string; match: string; after: string };
  score: number;
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

export function searchPlaces(query: string, places: Place[], thoughts: Thought[], limit = 20): SearchHit[] {
  const q = norm(query.trim());
  if (!q) return [];
  const best = new Map<string, SearchHit>();
  const keep = (hit: SearchHit) => {
    const prev = best.get(hit.placeId);
    if (!prev || hit.score > prev.score) best.set(hit.placeId, hit);
  };

  for (const p of places) {
    const name = norm(p.name);
    const i = name.indexOf(q);
    if (i === -1) continue;
    keep({ placeId: p.id, via: 'name', score: i === 0 ? 3 : 2 });
  }
  for (const t of thoughts) {
    const body = norm(t.body);
    const i = body.indexOf(q);
    if (i === -1) continue;
    // Normalization keeps string length for Latin text, so indexes map back.
    const start = Math.max(0, i - 24);
    const end = Math.min(t.body.length, i + q.length + 32);
    keep({
      placeId: t.placeId,
      via: 'thought',
      score: 1,
      snippet: {
        before: (start > 0 ? '…' : '') + t.body.slice(start, i),
        match: t.body.slice(i, i + q.length),
        after: t.body.slice(i + q.length, end) + (end < t.body.length ? '…' : ''),
      },
    });
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * Split a name around what you typed so the matching letters can be bold
 * ("Luc" in "Lucali"). Accent-insensitive. A fuzzy match with no exact overlap
 * comes back unsplit.
 */
export function highlight(name: string, query: string): { before: string; match: string; after: string } {
  const q = norm(query.trim());
  const i = q ? norm(name).indexOf(q) : -1;
  if (i === -1) return { before: name, match: '', after: '' };
  return { before: name.slice(0, i), match: name.slice(i, i + q.length), after: name.slice(i + q.length) };
}

const KEYWORDS: [Category, RegExp][] = [
  ['coffee', /\b(coffee|cafe|café|espresso|roast|latte|matcha|tea)\b/],
  ['bar', /\b(bar|pub|tavern|wine|cocktail|saloon|brewery|beer|lounge|club)\b/],
  ['music', /\b(hall|ballroom|jazz|venue|theater|theatre|records|stage)\b/],
  ['museum', /\b(museum|gallery|moma|met|guggenheim|whitney|ps1)\b/],
  ['park', /\b(park|garden|pier|meadow|playground|beach)\b/],
  ['view', /\b(view|rooftop|roof|overlook|bridge|lookout)\b/],
  ['shop', /\b(shop|store|books|market|vintage|boutique|records)\b/],
  ['food', /\b(pizza|pizzeria|deli|tacos?|ramen|sushi|burger|bakery|bagels?|kitchen|diner|grill|noodle|dumpling|restaurant|trattoria|bistro)\b/],
];

/** One-tap category guess from what the user typed; default 'other'. */
export function guessCategory(name: string): Category {
  const n = norm(name);
  for (const [cat, re] of KEYWORDS) if (re.test(n)) return cat;
  return 'other';
}
