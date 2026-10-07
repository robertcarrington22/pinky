// "Search places, friends & thoughts": typing "red booth" finds the bar you wrote it
// about, "pri" finds Priya, "lucali" finds the place Mo gave a 10.

import { KINDS, kindFromName } from './kinds.ts';
import type { Category, Person, Place, Thought } from './types.ts';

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

/** One-tap category guess from what the user typed ("Ottomanelli's Meats" -> shop); default 'other'. */
export function guessCategory(name: string): Category {
  const k = kindFromName(name);
  return k ? KINDS[k].category : 'other';
}

/**
 * Friends by name or handle ("pri", "@priyaeats", "mo"), accent-insensitive. First-name
 * prefixes rank highest, then any word of the name, then the handle, then anywhere.
 */
export function searchPeople(query: string, people: Person[], meId: string, limit = 5): Person[] {
  const q = norm(query.trim()).replace(/^@/, '');
  if (!q) return [];
  const rank = (p: Person): number => {
    const name = norm(p.name);
    const handle = norm(p.handle);
    if (name.startsWith(q)) return 4;
    if (name.split(/\s+/).some((w) => w.startsWith(q))) return 3;
    if (handle.startsWith(q)) return 2;
    if (name.includes(q) || handle.includes(q)) return 1;
    return 0;
  };
  return people
    .filter((p) => p.id !== meId)
    .map((p) => ({ p, r: rank(p) }))
    .filter((x) => x.r > 0)
    .sort((a, b) => b.r - a.r || a.p.name.localeCompare(b.p.name))
    .slice(0, limit)
    .map((x) => x.p);
}
