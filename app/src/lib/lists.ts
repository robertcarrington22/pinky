// Your own lists (proposal 1, Oct 21, 2026): "Coffee to work from", "Date spots". A title and
// places in order; shared as a link whose page (site/l, the public_list RPC) shows your scores
// and the notes you shared, never a Just me place. Pure, so it's tested.
import type { PlaceList } from './types.ts';

export const LIST_TITLE_MAX = 60;
export const LIST_BASE = 'https://pinky.expo.app/l/';

/** Trimmed, one line, at most 60 characters; empty means no title. */
export function cleanTitle(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, LIST_TITLE_MAX).trim();
}

export const listUrl = (slug: string) => `${LIST_BASE}?s=${slug}`;

/** What goes in the text when you share a list. */
export function listShareText(list: Pick<PlaceList, 'title' | 'slug'>): string {
  return `${list.title}, my list on Pinky: ${listUrl(list.slug)}`;
}

/** Add the place at the end, or take it out if it's there. */
export function toggled(list: PlaceList, placeId: string): PlaceList {
  const has = list.placeIds.includes(placeId);
  return { ...list, placeIds: has ? list.placeIds.filter((id) => id !== placeId) : [...list.placeIds, placeId] };
}

/** Your lists with this place in them. */
export function listsWith(lists: PlaceList[], placeId: string): PlaceList[] {
  return lists.filter((l) => l.placeIds.includes(placeId));
}

/** 12 hex characters from any source of random bytes (the store passes expo-crypto's). */
export function slugFrom(bytes: Uint8Array): string {
  return [...bytes.slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
