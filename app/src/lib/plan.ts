// Plan with friends (proposal 3, Oct 21, 2026): for you and the friends you pick, the places
// worth a vote. First, places on more than one of your lists; then places one of you loved
// (8+) that the others haven't been to. Never a place everyone's been, never one of your Just
// me places (the link's page shows every option's name to the group). Friends' Just me places
// never reach the phone at all. Pure, so it's tested.
import type { Visit } from './types.ts';

export type PlanCandidate = { placeId: string; why: string; weight: number };

const LOVED = 8;

/** "you", "Mo", "you and Mo", "you, Mo and Priya". */
export function namesList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** "On your list and Mo’s", "On Mo’s and Priya’s lists". */
function listedBy(names: string[]): string {
  const others = names.filter((n) => n !== 'you').map((n) => `${n}’s`);
  if (names.includes('you')) return others.length ? `On your list and ${namesList(others)}` : 'On your list';
  return `On ${namesList(others)} ${others.length > 1 ? 'lists' : 'list'}`;
}

/** `fits`: which places count (the app passes "places you'd go out to"). */
export function planCandidates(group: string[], meId: string, visits: Visit[], nameOf: (id: string) => string, max = 8, fits: (placeId: string) => boolean = () => true): PlanCandidate[] {
  const members = new Set(group);
  const byPlace = new Map<string, Visit[]>();
  const hidden = new Set<string>();
  for (const v of visits) {
    if (!members.has(v.userId) || !fits(v.placeId)) continue;
    if (v.userId === meId && v.onlyMe) hidden.add(v.placeId);
    const arr = byPlace.get(v.placeId) ?? [];
    arr.push(v);
    byPlace.set(v.placeId, arr);
  }
  const name = (id: string) => (id === meId ? 'you' : nameOf(id));
  const out: PlanCandidate[] = [];
  for (const [placeId, vs] of byPlace) {
    if (hidden.has(placeId)) continue;
    const been = vs.filter((v) => v.status === 'been');
    if (been.length >= group.length) continue;
    const listed = vs.filter((v) => v.status === 'want');
    if (listed.length >= 2) {
      out.push({ placeId, why: listedBy(listed.map((v) => name(v.userId))), weight: 100 + listed.length * 10 });
      continue;
    }
    const lover = been.filter((v) => (v.score ?? 0) >= LOVED).sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
    if (lover && been.length === 1) {
      const others = group.filter((id) => id !== lover.userId).map(name);
      const who = lover.userId === meId ? 'Your' : `${nameOf(lover.userId)}’s`;
      const score = Number.isInteger(lover.score) ? String(lover.score) : (lover.score ?? 0).toFixed(1);
      out.push({ placeId, why: `${who} ${score} · new to ${namesList(others)}`, weight: 50 + (lover.score ?? 0) * 3 + listed.length * 5 });
    }
  }
  return out.sort((a, b) => b.weight - a.weight || a.placeId.localeCompare(b.placeId)).slice(0, max);
}

/** "Out with Mo and Priya". */
export function planTitle(friendNames: string[]): string {
  return friendNames.length ? `Out with ${namesList(friendNames)}` : 'Where should we go?';
}

export const PLAN_BASE = 'https://pinky.expo.app/p/';
export const planUrl = (slug: string) => `${PLAN_BASE}?s=${slug}`;
export const planShareText = (title: string, slug: string) => `${title}: pick where we go on Pinky ${planUrl(slug)}`;
