// Screen-space label collision for platforms without native displayPriority
// (web preview, Android). Greedy: highest priority claims its box first; ties go
// to the label nearer the screen center, matching MapKit's behaviour.

export type LabelBox = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  priority: number;
};

export function visibleLabels(boxes: LabelBox[], center = { x: 0, y: 0 }, pad = 4): Set<string> {
  const d2 = (b: LabelBox) => (b.x - center.x) ** 2 + (b.y - center.y) ** 2;
  const ordered = [...boxes].sort((a, b) => b.priority - a.priority || d2(a) - d2(b));
  const placed: LabelBox[] = [];
  const shown = new Set<string>();
  for (const b of ordered) {
    const hit = placed.some(
      (p) =>
        b.x - pad < p.x + p.width &&
        b.x + b.width + pad > p.x &&
        b.y - pad < p.y + p.height &&
        b.y + b.height + pad > p.y,
    );
    if (!hit) {
      placed.push(b);
      shown.add(b.id);
    }
  }
  return shown;
}
