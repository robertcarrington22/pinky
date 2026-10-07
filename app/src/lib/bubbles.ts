// Zoomed out, places collapse into bubbles that show a count and the 2–3 categories
// that dominate them. Three tiers, like the labels on Apple Maps: boroughs when you
// see the whole city, neighborhoods ("East Village") at city zoom, micro-neighborhoods
// ("Alphabet City", "Nolita") closer in, then the places themselves.

import { centroid } from './geo.ts';
import type { Category, LatLng } from './types.ts';

export type BubbleTier = 'borough' | 'area' | 'hood';

/** Below this zoom: one bubble per borough. */
export const BOROUGH_ZOOM = 11.6;
/** Below this zoom (and above BOROUGH_ZOOM): one per neighborhood, e.g. East Village. */
export const AREA_ZOOM = 13.1;
// Micro-neighborhoods from AREA_ZOOM up to geo.ts BUBBLE_ZOOM, where places take over.

export function bubbleTier(zoom: number): BubbleTier {
  if (zoom < BOROUGH_ZOOM) return 'borough';
  if (zoom < AREA_ZOOM) return 'area';
  return 'hood';
}

/** Where tapping a bubble of this tier should land: the start of the next tier, a little past it. */
export function nextTierZoom(tier: BubbleTier, placesZoom: number): number {
  return (tier === 'borough' ? BOROUGH_ZOOM : tier === 'area' ? AREA_ZOOM : placesZoom) + 0.25;
}

export type Bubbled = {
  id: string;
  coord: LatLng;
  /** The bubble this item belongs to at the current tier (a neighborhood id, an area, a borough). */
  group: string;
  /** What the bubble is called ("Alphabet City"). */
  name: string;
  /** The next tier up ("East Village"): names the bubble when overlapping siblings fold together. */
  parent?: string;
  category: Category;
  /** Counts toward the bubble's accent badge (e.g. shared with the friend in view). */
  highlight?: boolean;
};

export type Bubble = {
  key: string;
  name: string;
  parent?: string;
  center: LatLng;
  count: number;
  highlightCount: number;
  topCategories: Category[];
  memberIds: string[];
};

export function bubblesBy(items: Bubbled[], maxIcons = 3): Bubble[] {
  const groups = new Map<string, Bubbled[]>();
  for (const it of items) {
    const g = groups.get(it.group);
    if (g) g.push(it);
    else groups.set(it.group, [it]);
  }
  const out: Bubble[] = [];
  for (const [key, members] of groups) {
    const counts = new Map<Category, number>();
    for (const m of members) counts.set(m.category, (counts.get(m.category) ?? 0) + 1);
    // Most common first; ties broken by category name so the order is stable.
    const topCategories = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, maxIcons)
      .map(([c]) => c);
    out.push({
      key,
      name: members[0].name,
      parent: members[0].parent,
      center: centroid(members.map((m) => m.coord)),
      count: members.length,
      highlightCount: members.filter((m) => m.highlight).length,
      topCategories,
      memberIds: members.map((m) => m.id),
    });
  }
  return out.sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/** Bubble diameter grows gently (square root) with count. */
export function bubbleSize(count: number): number {
  return Math.round(36 + 6 * Math.sqrt(Math.max(0, count - 1)));
}

export type MergedBubble = Bubble & {
  /** Bubbles folded into this one besides its own (by name). */
  absorbed: string[];
  /** What to call it: its own name, the shared parent of everything folded in, or "Name +2". */
  label: string;
};

/**
 * Bubbles that would overlap on screen at this zoom fold into the biggest one nearby,
 * so the map never shows a pile. A fold of siblings takes their parent's name
 * (Alphabet City + East Village reads "East Village"); otherwise "Biggest +N".
 * `gapPx` is the minimum clear space between neighbouring bubbles.
 */
export function mergeOverlapping(bubbles: Bubble[], zoom: number, gapPx = 18): MergedBubble[] {
  const metersPerPx = (lat: number) => (156543.03 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  const out: (MergedBubble & { parents: Set<string | undefined> })[] = [];
  for (const b of [...bubbles].sort((x, y) => y.count - x.count || x.key.localeCompare(y.key))) {
    const host = out.find((o) => {
      const mpp = metersPerPx(o.center.latitude);
      const dx = (b.center.longitude - o.center.longitude) * 111_320 * Math.cos((o.center.latitude * Math.PI) / 180);
      const dy = (b.center.latitude - o.center.latitude) * 110_540;
      const px = Math.hypot(dx, dy) / mpp;
      return px < (bubbleSize(o.count) + bubbleSize(b.count)) / 2 + gapPx;
    });
    if (!host) {
      out.push({ ...b, memberIds: [...b.memberIds], absorbed: [], label: b.name, parents: new Set([b.parent]) });
      continue;
    }
    // Folding in keeps the host's position (it's the bigger one).
    const counts = new Map<Category, number>();
    host.topCategories.forEach((c, i) => counts.set(c, 3 - i));
    b.topCategories.forEach((c, i) => counts.set(c, (counts.get(c) ?? 0) + (3 - i) * (b.count / host.count)));
    host.count += b.count;
    host.highlightCount += b.highlightCount;
    host.memberIds = [...host.memberIds, ...b.memberIds];
    host.absorbed.push(b.name);
    host.parents.add(b.parent);
    host.topCategories = [...counts.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([c]) => c);
    const [only] = host.parents;
    host.label = host.parents.size === 1 && only ? only : `${host.name} +${host.absorbed.length}`;
  }
  return out.map(({ parents: _parents, ...b }) => b);
}

/** Rough on-screen box of a bubble (circle, icons and name) or of a quiet name label. */
function box(count: number, label: string): { w: number; h: number } {
  const text = label.length * 7.5 + 12;
  if (count === 0) return { w: text, h: 22 };
  const s = bubbleSize(count);
  return { w: Math.max(s, text), h: s + 36 };
}

/**
 * Names for the bubbles you have no places in yet ("Tribeca", "Financial District"),
 * drawn quietly: count 0, no icons. Only those inside `view` (center ± half-spans in
 * degrees) and clear of every real bubble and of each other, biggest neighborhoods
 * first in the order given.
 */
export function quietLabels(
  landmarks: { group: string; name: string; center: LatLng }[],
  taken: MergedBubble[],
  zoom: number,
  view: { center: LatLng; halfLat: number; halfLng: number },
): MergedBubble[] {
  const lat0 = view.center.latitude;
  const mpp = (156543.03 * Math.cos((lat0 * Math.PI) / 180)) / 2 ** zoom;
  const px = (c: LatLng) => ({
    x: ((c.longitude - view.center.longitude) * 111_320 * Math.cos((lat0 * Math.PI) / 180)) / mpp,
    y: ((c.latitude - lat0) * 110_540) / mpp,
  });
  const placed: { x: number; y: number; w: number; h: number }[] = taken.map((b) => ({ ...px(b.center), ...box(b.count, b.label) }));
  const used = new Set(taken.flatMap((b) => [b.key, ...b.absorbed]));
  const usedNames = new Set(taken.flatMap((b) => [b.name, ...b.absorbed]));
  const out: MergedBubble[] = [];
  for (const l of landmarks) {
    if (used.has(l.group) || usedNames.has(l.name)) continue;
    if (Math.abs(l.center.latitude - lat0) > view.halfLat || Math.abs(l.center.longitude - view.center.longitude) > view.halfLng) continue;
    const p = { ...px(l.center), ...box(0, l.name) };
    const clear = placed.every((q) => Math.abs(p.x - q.x) * 2 > p.w + q.w || Math.abs(p.y - q.y) * 2 > p.h + q.h);
    if (!clear) continue;
    placed.push(p);
    out.push({ key: l.group, name: l.name, label: l.name, center: l.center, count: 0, highlightCount: 0, topCategories: [], memberIds: [], absorbed: [] });
  }
  return out;
}

/**
 * Like map labels: when two bubbles' names would collide on screen, the bigger bubble
 * keeps its name and the smaller one shows just its count. Bubbles themselves stay put.
 */
export function declutterLabels(bubbles: MergedBubble[], zoom: number): MergedBubble[] {
  if (bubbles.length < 2) return bubbles;
  const lat0 = bubbles[0].center.latitude;
  const lng0 = bubbles[0].center.longitude;
  const mpp = (156543.03 * Math.cos((lat0 * Math.PI) / 180)) / 2 ** zoom;
  const px = (c: LatLng) => ({
    x: ((c.longitude - lng0) * 111_320 * Math.cos((lat0 * Math.PI) / 180)) / mpp,
    y: -((c.latitude - lat0) * 110_540) / mpp,
  });
  // Name sits under the circle: a box centered below it.
  type Rect = { x: number; y: number; w: number; h: number };
  const hit = (a: Rect, b: Rect) => Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;
  const circles: Rect[] = bubbles.map((b) => {
    const s = bubbleSize(b.count);
    return { ...px(b.center), w: s, h: s + 14 };
  });
  const kept: Rect[] = [];
  const order = bubbles.map((b, i) => i).sort((i, j) => bubbles[j].count - bubbles[i].count);
  const out = bubbles.slice();
  for (const i of order) {
    const b = bubbles[i];
    if (!b.label) continue;
    const c = px(b.center);
    const s = bubbleSize(b.count);
    const rect = { x: c.x, y: c.y + s / 2 + 12, w: b.label.length * 7.5 + 8, h: 16 };
    const clashes = kept.some((k) => hit(rect, k)) || circles.some((k, j) => j !== i && hit(rect, k));
    if (clashes) out[i] = { ...b, label: '' };
    else kept.push(rect);
  }
  return out;
}
