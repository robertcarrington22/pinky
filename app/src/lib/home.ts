// What Home says, worked out from your map: a greeting for right now, places waiting for
// your score, the friends' visits worth knowing about this week, one thing to remember,
// the neighborhoods at the edges of your map, and the diary's filters. Pure, so it's tested.
import { distanceM } from './geo.ts';
import type { Category, Neighborhood, Person, Place, Thought, Visit } from './types.ts';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_MS = 86_400_000;

export function dayPart(d: Date): 'morning' | 'afternoon' | 'evening' | 'night' {
  const h = d.getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 21) return 'evening';
  return 'night';
}

/** "Friday night in Williamsburg." (late night still counts as the evening before). */
export function greeting(d: Date, hood: string | null): string {
  const day = d.getHours() < 5 ? new Date(d.getTime() - 6 * 3_600_000) : d;
  return `${DAYS[day.getDay()]} ${dayPart(d)}${hood ? ` in ${hood}` : ''}.`;
}

/**
 * What the moment is for, as a request Ask Pinky can plan: coffee in the morning, lunch on a
 * weekday, a slow afternoon on the weekend, dinner on a weeknight, a whole night out on Friday
 * and Saturday, and a bar that's still going late.
 */
export function tonightAsk(d: Date, hood: string | null): string {
  const where = hood ?? 'near me';
  const at = hood ? `in ${hood}` : 'near me';
  const day = DAYS[d.getDay()];
  const weekendDay = d.getDay() === 0 || d.getDay() === 6;
  const weekendNight = d.getDay() === 5 || d.getDay() === 6;
  switch (dayPart(d)) {
    case 'morning':
      return `Coffee I can sit with ${at}`;
    case 'afternoon':
      return weekendDay ? `A slow ${day} afternoon ${at}: a walk and somewhere to eat` : `${day} lunch ${at}, under $30 a person`;
    case 'evening':
      return weekendNight ? `${day} night ${at}: dinner, then a drink nearby, under $80 each` : `${day} dinner ${at}, under $60 a person`;
    default:
      return `A bar ${where === 'near me' ? 'near me' : `in ${where}`} that’s still going`;
  }
}

/** Places you were at (auto check-in) that still need a score, newest first. */
export function waitingForScore(meId: string, visits: Visit[], places: Map<string, Place>): Place[] {
  return visits
    .filter((v) => v.userId === meId && v.status === 'been' && v.score === null && places.has(v.placeId))
    .sort((a, b) => (b.firstVisitedOn ?? b.updatedAt).localeCompare(a.firstVisitedOn ?? a.updatedAt))
    .map((v) => places.get(v.placeId)!);
}

export type FriendNews = { visit: Visit; person: Person; place: Place; reason: 'list' | 'both' | 'top' };

/**
 * Friends' visits from the last two weeks that matter to you: a place on your list, one
 * you both love, or a friend's 9 or 10. At most `max`, one per place.
 */
export function friendsThisWeek(meId: string, visits: Visit[], people: Person[], places: Map<string, Place>, today: Date, max = 2): FriendNews[] {
  const mine = new Map(visits.filter((v) => v.userId === meId).map((v) => [v.placeId, v]));
  const since = new Date(today.getTime() - 14 * DAY_MS).toISOString().slice(0, 10);
  const rank = { list: 0, both: 1, top: 2 } as const;
  const news: FriendNews[] = [];
  for (const v of visits) {
    if (v.userId === meId || v.status !== 'been' || v.score === null || !v.firstVisitedOn || v.firstVisitedOn < since) continue;
    const person = people.find((p) => p.id === v.userId);
    const place = places.get(v.placeId);
    if (!person || !place) continue;
    const m = mine.get(v.placeId);
    const reason = m?.status === 'want' ? 'list' : m?.status === 'been' && (m.score ?? 0) >= 8 && v.score >= 8 ? 'both' : v.score >= 9 ? 'top' : null;
    if (reason) news.push({ visit: v, person, place, reason });
  }
  news.sort((a, b) => rank[a.reason] - rank[b.reason] || (b.visit.firstVisitedOn ?? '').localeCompare(a.visit.firstVisitedOn ?? ''));
  const seen = new Set<string>();
  return news.filter((n) => !seen.has(n.place.id) && seen.add(n.place.id)).slice(0, max);
}

/**
 * One thing you wrote, brought back: the note closest to a monthly anniversary (a month
 * ago, two months ago…), at least three weeks old. Photos and longer notes win ties.
 */
export function rememberThis(meId: string, thoughts: Thought[], today: Date): { thought: Thought; when: string } | null {
  const t0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  let best: { thought: Thought; months: number; score: number } | null = null;
  for (const t of thoughts) {
    if (t.userId !== meId || (!t.body && !t.photo)) continue;
    const [y, m, d] = t.visitedOn.split('-').map(Number);
    const days = Math.round((t0 - Date.UTC(y, m - 1, d)) / DAY_MS);
    if (days < 21) continue;
    const months = Math.max(1, Math.round(days / 30.44));
    const off = Math.abs(days - months * 30.44);
    const score = off - (t.photo ? 3 : 0) - Math.min(2, t.body.length / 60);
    if (!best || score < best.score) best = { thought: t, months, score };
  }
  if (!best) return null;
  const n = best.months;
  const when = n === 1 ? 'A month ago' : n < 12 ? `${['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven'][n - 2]} months ago` : 'A year ago';
  return { thought: best.thought, when };
}

export type Edge = { hood: Neighborhood; next: string; friend?: { name: string; place: string; score: number } };

/**
 * Neighborhoods at the edges of your map: ones you haven't been to, close to ones you
 * have. Those with a friend's 8+ come first ("Mo's 9 is there"), then the nearest.
 */
export function edgesOfMap(
  known: Set<string>,
  hoods: Neighborhood[],
  friendFaves: { hoodId: string; friend: string; place: string; score: number }[],
  max = 2,
  reachM = 1800,
): Edge[] {
  const knownHoods = hoods.filter((h) => known.has(h.id));
  const out: (Edge & { d: number })[] = [];
  for (const h of hoods) {
    if (known.has(h.id)) continue;
    let near: Neighborhood | null = null;
    let d = Infinity;
    for (const k of knownHoods) {
      const dist = distanceM(h.center, k.center);
      if (dist < d) [d, near] = [dist, k];
    }
    if (!near || d > reachM) continue;
    const fave = friendFaves.filter((f) => f.hoodId === h.id).sort((a, b) => b.score - a.score)[0];
    out.push({ hood: h, next: near.name, friend: fave && { name: fave.friend, place: fave.place, score: fave.score }, d });
  }
  out.sort((a, b) => Number(!!b.friend) - Number(!!a.friend) || (b.friend?.score ?? 0) - (a.friend?.score ?? 0) || a.d - b.d);
  return out.slice(0, max).map(({ d: _d, ...e }) => e);
}

export type DiaryFilter = { hood: string | null; category: Category | null };

/** The diary's filters: your neighborhoods (most places first) and the kinds of places you go. */
export function filterOptions(
  meId: string,
  visits: Visit[],
  places: Map<string, Place>,
  hoodName: (id: string) => string | undefined,
): { hoods: { id: string; name: string; count: number }[]; categories: { category: Category; count: number }[] } {
  const hoods = new Map<string, number>();
  const cats = new Map<Category, number>();
  for (const v of visits) {
    if (v.userId !== meId || v.status !== 'been') continue;
    const p = places.get(v.placeId);
    if (!p) continue;
    hoods.set(p.neighborhoodId, (hoods.get(p.neighborhoodId) ?? 0) + 1);
    cats.set(p.category, (cats.get(p.category) ?? 0) + 1);
  }
  return {
    hoods: [...hoods.entries()]
      .map(([id, count]) => ({ id, name: hoodName(id) ?? '', count }))
      .filter((h) => h.name)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    categories: [...cats.entries()].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count),
  };
}

export function matchesFilter(place: Place, f: DiaryFilter): boolean {
  return (!f.hood || place.neighborhoodId === f.hood) && (!f.category || place.category === f.category);
}

/** One place on your list, for Home's "To try" row. */
export type TryItem = {
  place: Place;
  /** ISO date it went on your list. */
  listedOn: string | null;
  /** Meters from you, when we know where you are. */
  away: number | null;
  /** The friend who rated it highest, if any friend has been. */
  friend: { name: string; score: number } | null;
};

/**
 * Your list for Home: nearest first when we know where you are, else newest first, each with
 * the friend who loved it most (Robert, Oct 13, 2026: "your to try list needs to be more
 * established"). Up to `max`; the rest is one tap away ("See all").
 */
export function toTry(meId: string, visits: Visit[], places: Map<string, Place>, people: Person[], here: { latitude: number; longitude: number } | null, max = 8): TryItem[] {
  const names = new Map(people.map((x) => [x.id, x.name]));
  const best = new Map<string, { name: string; score: number }>();
  for (const v of visits) {
    if (v.userId === meId || v.status !== 'been' || v.score === null) continue;
    const name = names.get(v.userId);
    if (!name) continue;
    const cur = best.get(v.placeId);
    if (!cur || v.score > cur.score) best.set(v.placeId, { name, score: v.score });
  }
  const items: TryItem[] = [];
  for (const v of visits) {
    if (v.userId !== meId || v.status !== 'want') continue;
    const place = places.get(v.placeId);
    if (!place) continue;
    items.push({ place, listedOn: v.listedOn ?? null, away: here ? distanceM(here, place.coord) : null, friend: best.get(v.placeId) ?? null });
  }
  items.sort((a, b) => (a.away !== null && b.away !== null ? a.away - b.away : (b.listedOn ?? '').localeCompare(a.listedOn ?? '')));
  return items.slice(0, max);
}

/** What one friend brings to a place on your feed: their score and what they shared. */
export type FriendTake = { person: Person; score: number | null; notes: { id: string; body: string; photo?: string; on: string }[] };

/**
 * Friends who've been to a place, for a feed entry you tap open on Home (Robert, Oct 13, 2026):
 * best score first, each with up to two notes or photos they chose to share, newest first.
 * Never anything they kept private.
 */
export function friendsAt(placeId: string, meId: string, visits: Visit[], thoughts: Thought[], people: Person[], maxNotes = 2): FriendTake[] {
  const takes: FriendTake[] = [];
  for (const v of visits) {
    if (v.placeId !== placeId || v.userId === meId || v.status !== 'been') continue;
    const person = people.find((x) => x.id === v.userId);
    if (!person) continue;
    const notes = thoughts
      .filter((t) => t.placeId === placeId && t.userId === v.userId && t.shared && (t.body.trim() || t.photo))
      .sort((a, b) => b.visitedOn.localeCompare(a.visitedOn))
      .slice(0, maxNotes)
      .map((t) => ({ id: t.id, body: t.body.trim(), photo: t.photo, on: t.visitedOn }));
    takes.push({ person, score: v.score, notes });
  }
  return takes.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
}

/** One moment in Home's feed: a friend's visit, what they shared, and what it means to you. */
export type FeedItem = {
  key: string;
  person: Person;
  place: Place;
  visit: Visit;
  /** Their newest shared note or photo there, if any. */
  note: { body: string; photo?: string } | null;
  /** Why it matters to you: on your list, a place you've been (with your score), or new to you. */
  you: { kind: 'list' } | { kind: 'been'; score: number | null } | { kind: 'new' };
};

/**
 * Home as a quiet news feed (Robert, Oct 13, 2026): friends' scored visits from the last
 * `weeks` weeks, newest first, one per friend and place, each with what they chose to share.
 * Dated by the week in the UI, never the day.
 */
export function friendsFeed(meId: string, visits: Visit[], thoughts: Thought[], people: Person[], places: Map<string, Place>, today: Date, weeks = 8, max = 24): FeedItem[] {
  const mine = new Map(visits.filter((v) => v.userId === meId).map((v) => [v.placeId, v]));
  const since = new Date(today.getTime() - weeks * 7 * DAY_MS).toISOString().slice(0, 10);
  const items: FeedItem[] = [];
  const seen = new Set<string>();
  const recent = visits
    .filter((v) => v.userId !== meId && v.status === 'been' && v.score !== null && !!v.firstVisitedOn && v.firstVisitedOn >= since)
    .sort((a, b) => (b.firstVisitedOn ?? '').localeCompare(a.firstVisitedOn ?? ''));
  for (const v of recent) {
    const key = `${v.userId}:${v.placeId}`;
    if (seen.has(key)) continue;
    const person = people.find((x) => x.id === v.userId);
    const place = places.get(v.placeId);
    if (!person || !place) continue;
    seen.add(key);
    const t = thoughts
      .filter((x) => x.userId === v.userId && x.placeId === v.placeId && x.shared && (x.body.trim() || x.photo))
      .sort((a, b) => b.visitedOn.localeCompare(a.visitedOn))[0];
    const m = mine.get(v.placeId);
    const you: FeedItem['you'] = m?.status === 'want' ? { kind: 'list' } : m?.status === 'been' ? { kind: 'been', score: m.score } : { kind: 'new' };
    items.push({ key, person, place, visit: v, note: t ? { body: t.body.trim(), photo: t.photo } : null, you });
    if (items.length >= max) break;
  }
  return items;
}
