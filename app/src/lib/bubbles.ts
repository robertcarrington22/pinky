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
  return Math.round(30 + 5 * Math.sqrt(Math.max(0, count - 1)));
}

/** A bubble's full height on screen: its icons, the circle, and the gap above its name. */
export function bubbleHeight(count: number): number {
  return bubbleSize(count) + 12;
}

/** Room a bubble and its name take: width, height above the point, height below it. */
export function footprint(count: number, name: string): { w: number; above: number; below: number } {
  return { w: Math.max(bubbleSize(count), name.length * 8.5 + 6), above: bubbleHeight(count), below: 22 };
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
export function mergeOverlapping(bubbles: Bubble[], zoom: number, gapPx = 18, withNames = false): MergedBubble[] {
  const metersPerPx = (lat: number) => (156543.03 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  const out: (MergedBubble & { parents: Set<string | undefined> })[] = [];
  for (const b of [...bubbles].sort((x, y) => y.count - x.count || x.key.localeCompare(y.key))) {
    const host = out.find((o) => {
      const mpp = metersPerPx(o.center.latitude);
      const dx = ((b.center.longitude - o.center.longitude) * 111_320 * Math.cos((o.center.latitude * Math.PI) / 180)) / mpp;
      const dy = -((b.center.latitude - o.center.latitude) * 110_540) / mpp;
      if (!withNames) return Math.hypot(dx, dy) < (bubbleSize(o.count) + bubbleSize(b.count)) / 2 + gapPx;
      // Each bubble's footprint: the bubble above its point and its one-line name below.
      const fa = footprint(o.count, o.name);
      const fb = footprint(b.count, b.name);
      const overlapX = Math.abs(dx) < (fa.w + fb.w) / 2 + gapPx;
      const overlapY = dy > 0 ? dy < fa.below + fb.above + gapPx : -dy < fb.below + fa.above + gapPx;
      return overlapX && overlapY;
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
