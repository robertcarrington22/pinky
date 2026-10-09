// Which pins get a name under them. Like Apple Maps: a label shows only where it fits,
// without covering another label or another pin. The most important places claim
// room first (the one you opened, then the ones you love); the rest stay unnamed
// until you zoom in far enough to make room.
import type { LatLng } from './types.ts';

export type LabelCandidate = {
  id: string;
  coord: LatLng;
  /** Pin diameter in px. */
  size: number;
  /** Rough label width in px (labelWidth). */
  width: number;
  /** Higher claims room first. */
  priority: number;
};

const LABEL_H = 16;
const GAP = 3;
const PAD = 2;

/** About how wide "Maison Premiere  9" sets at 12.5 px semibold, capped like the marker. */
export function labelWidth(name: string, score: string, max = 132): number {
  return Math.min(max, Math.round(name.length * 6.6 + (score ? score.length * 6.5 + 8 : 0)));
}

type Box = { x0: number; y0: number; x1: number; y1: number };
const hits = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** World pixels at this zoom (256 px tiles), so only relative positions matter. */
function project(c: LatLng, zoom: number): { x: number; y: number } {
  const scale = 256 * 2 ** zoom;
  const lat = (c.latitude * Math.PI) / 180;
  return {
    x: ((c.longitude + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(Math.PI / 4 + lat / 2)) / Math.PI) / 2) * scale,
  };
}

/** The ids whose labels fit at this zoom. */
export function placeLabels(cands: LabelCandidate[], zoom: number): Set<string> {
  const pts = cands.map((c) => ({ c, ...project(c.coord, zoom) }));
  const pins: Box[] = pts.map(({ c, x, y }) => ({ x0: x - c.size / 2, y0: y - c.size / 2, x1: x + c.size / 2, y1: y + c.size / 2 }));
  const placed: Box[] = [];
  const out = new Set<string>();
  const order = pts.map((_, i) => i).sort((a, b) => pts[b].c.priority - pts[a].c.priority);
  for (const i of order) {
    const { c, x, y } = pts[i];
    const top = y + c.size / 2 + GAP;
    const box = { x0: x - c.width / 2 - PAD, y0: top, x1: x + c.width / 2 + PAD, y1: top + LABEL_H };
    if (placed.some((b) => hits(box, b))) continue;
    if (pins.some((b, j) => j !== i && hits(box, b))) continue;
    placed.push(box);
    out.add(c.id);
  }
  return out;
}
