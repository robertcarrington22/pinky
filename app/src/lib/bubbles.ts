// Zoomed out, places collapse into one bubble per neighborhood showing a count
// and the 2–3 categories that dominate it. Zooming in springs them apart.

import { centroid } from './geo.ts';
import type { Category, LatLng } from './types.ts';

export type Bubbled = {
  id: string;
  coord: LatLng;
  neighborhoodId: string;
  category: Category;
  /** Counts toward the bubble's accent badge (e.g. shared with the friend in view). */
  highlight?: boolean;
};

export type Bubble = {
  neighborhoodId: string;
  center: LatLng;
  count: number;
  highlightCount: number;
  topCategories: Category[];
  memberIds: string[];
};

export function bubblesByNeighborhood(items: Bubbled[], maxIcons = 3): Bubble[] {
  const groups = new Map<string, Bubbled[]>();
  for (const it of items) {
    const g = groups.get(it.neighborhoodId);
    if (g) g.push(it);
    else groups.set(it.neighborhoodId, [it]);
  }
  const out: Bubble[] = [];
  for (const [neighborhoodId, members] of groups) {
    const counts = new Map<Category, number>();
    for (const m of members) counts.set(m.category, (counts.get(m.category) ?? 0) + 1);
    // Most common first; ties broken by category name so the order is stable.
    const topCategories = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, maxIcons)
      .map(([c]) => c);
    out.push({
      neighborhoodId,
      center: centroid(members.map((m) => m.coord)),
      count: members.length,
      highlightCount: members.filter((m) => m.highlight).length,
      topCategories,
      memberIds: members.map((m) => m.id),
    });
  }
  return out.sort((a, b) => b.count - a.count);
}

/** Bubble diameter grows gently (square root) with count. */
export function bubbleSize(count: number): number {
  return Math.round(36 + 6 * Math.sqrt(Math.max(0, count - 1)));
}

export type MergedBubble = Bubble & {
  /** Neighborhoods folded into this bubble besides its own (shown as "+2"). */
  absorbed: string[];
};

/**
 * Bubbles that would overlap on screen at this zoom fold into the biggest one
 * nearby (Downtown Manhattan at city zoom), so the map never shows a pile.
 * `gapPx` is the minimum clear space between neighbouring bubbles.
 */
export function mergeOverlapping(bubbles: Bubble[], zoom: number, gapPx = 26): MergedBubble[] {
  const metersPerPx = (lat: number) => (156543.03 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  const out: MergedBubble[] = [];
  for (const b of [...bubbles].sort((x, y) => y.count - x.count)) {
    const host = out.find((o) => {
      const mpp = metersPerPx(o.center.latitude);
      const dx = (b.center.longitude - o.center.longitude) * 111_320 * Math.cos((o.center.latitude * Math.PI) / 180);
      const dy = (b.center.latitude - o.center.latitude) * 110_540;
      const px = Math.hypot(dx, dy) / mpp;
      return px < (bubbleSize(o.count) + bubbleSize(b.count)) / 2 + gapPx;
    });
    if (!host) {
      out.push({ ...b, absorbed: [] });
      continue;
    }
    // Folding in keeps the host's position (it's the bigger one) and name.
    const counts = new Map<Category, number>();
    host.topCategories.forEach((c, i) => counts.set(c, 3 - i));
    b.topCategories.forEach((c, i) => counts.set(c, (counts.get(c) ?? 0) + (3 - i) * (b.count / host.count)));
    host.count += b.count;
    host.highlightCount += b.highlightCount;
    host.memberIds = [...host.memberIds, ...b.memberIds];
    host.absorbed.push(b.neighborhoodId, ...('absorbed' in b ? (b as MergedBubble).absorbed : []));
    host.topCategories = [...counts.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([c]) => c);
  }
  return out;
}
