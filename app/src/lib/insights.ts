// What Pinky learns from everyone (Oct 22, 2026; migration *_community.sql). People add, in one
// optional tap each, what a place costs, what it's good for, a photo for everyone, and fixes
// ("closed for good"). Every night the server folds it into place_insights; the app shows it as
// one quiet line ("About $$ · good for dates and groups · 12 people on Pinky"), photos without
// names, and Trending. The rules match the server's: only aggregates of three or more people,
// never a Just me place. mockInsights is the same math for the demo and tests. Pure.
import type { Place, Thought, Visit } from './types.ts';

export const GOOD_FOR = ['dates', 'groups', 'solo', 'working', 'late', 'celebrating'] as const;
export type GoodFor = (typeof GOOD_FOR)[number];
export const GOOD_FOR_LABEL: Record<GoodFor, string> = {
  dates: 'Dates',
  groups: 'Groups',
  solo: 'Going solo',
  working: 'Working',
  late: 'Late night',
  celebrating: 'Celebrating',
};
/** The fewest people an aggregate is shown for. */
export const MIN_PEOPLE = 3;

export type Insights = {
  people: number;
  priceLevel: number | null;
  goodFor: string[];
  publicPhotos: number;
  trending: boolean;
  closedReports: number;
};

export const priceLabel = (level: number) => '$'.repeat(Math.max(1, Math.min(4, Math.round(level))));

function andList(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

/** "About $$ · good for dates and groups · 12 people on Pinky", or null when there's nothing yet. */
export function insightLine(i: Insights | undefined): string | null {
  if (!i) return null;
  const parts = [
    i.priceLevel ? `About ${priceLabel(i.priceLevel)}` : null,
    i.goodFor.length ? `good for ${andList(i.goodFor.slice(0, 3).map((g) => (GOOD_FOR_LABEL[g as GoodFor] ?? g).toLowerCase()))}` : null,
    i.people >= MIN_PEOPLE ? `${i.people} people on Pinky` : null,
  ].filter((x): x is string => !!x);
  if (!parts.length) return null;
  const line = parts.join(' · ');
  return line[0].toUpperCase() + line.slice(1);
}

const twoWeeksBefore = (today: string) => new Date(new Date(`${today}T12:00:00Z`).getTime() - 14 * 86_400_000).toISOString().slice(0, 10);
const fresh = (v: Visit, since: string) => (v.status === 'want' && (v.listedOn ?? '') >= since) || (v.status === 'been' && (v.firstVisitedOn ?? '') >= since);

/** The server's nightly math, for the demo (and to test the rules). */
export function mockInsights(placeId: string, visits: Visit[], thoughts: Thought[], today: string): Insights {
  const vs = visits.filter((v) => v.placeId === placeId && !v.onlyMe);
  const hidden = new Set(visits.filter((v) => v.placeId === placeId && v.onlyMe).map((v) => v.userId));
  const prices = vs.map((v) => v.priceLevel).filter((x): x is number => typeof x === 'number');
  const counts = new Map<number, number>();
  for (const x of prices) counts.set(x, (counts.get(x) ?? 0) + 1);
  const price = prices.length >= MIN_PEOPLE ? [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0] : null;
  const tags = new Map<string, number>();
  for (const v of vs) for (const g of v.goodFor ?? []) tags.set(g, (tags.get(g) ?? 0) + 1);
  const since = twoWeeksBefore(today);
  const been = vs.filter((v) => v.status === 'been').length;
  return {
    people: been >= MIN_PEOPLE ? been : 0,
    priceLevel: price,
    goodFor: [...tags.entries()].filter(([, c]) => c >= MIN_PEOPLE).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([g]) => g),
    publicPhotos: thoughts.filter((t) => t.placeId === placeId && t.photo && t.photoPublic && !hidden.has(t.userId)).length,
    trending: vs.filter((v) => fresh(v, since)).length >= MIN_PEOPLE,
    closedReports: 0,
  };
}

/** Trending for the demo: places three or more people added or went to in two weeks, busiest first. */
export function mockTrending(visits: Visit[], places: Map<string, Place>, today: string, limit = 10): { place: Place; people: number }[] {
  const since = twoWeeksBefore(today);
  const by = new Map<string, number>();
  for (const v of visits) if (!v.onlyMe && fresh(v, since)) by.set(v.placeId, (by.get(v.placeId) ?? 0) + 1);
  return [...by.entries()]
    .filter(([id, n]) => n >= MIN_PEOPLE && places.has(id))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([id, people]) => ({ place: places.get(id)!, people }));
}
