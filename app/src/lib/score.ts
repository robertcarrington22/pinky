// The words that answer back while you scrub the 0–10 score row.
const WORDS = [
  'never again',
  'rough',
  'not for me',
  'meh',
  'okay',
  'fine',
  'pretty good',
  'good',
  'great',
  'obsessed',
  'perfect',
] as const;

export function scoreWord(score: number | null): string {
  if (score === null) return 'want to go';
  return WORDS[clampScore(score)];
}

export function clampScore(score: number): number {
  return Math.max(0, Math.min(10, Math.round(score)));
}

/**
 * Label priority for a marker: higher keeps its name when labels collide.
 * Favorites rise out of the map; low scores lose their names first.
 */
export function labelPriority(opts: { score: number | null; shared?: boolean; rank?: number }): number {
  if (opts.rank !== undefined) return 100 - opts.rank;
  let p = opts.score === null ? 20 : 30 + opts.score * 5; // 30..80
  if (opts.shared) p += 40;
  return p;
}

/** Map our numeric priority onto MapKit's three buckets. */
export function applePriority(priority: number): 'required' | 'high' | 'low' {
  if (priority >= 75) return 'required';
  if (priority >= 50) return 'high';
  return 'low';
}

/**
 * How big a pin draws at this zoom (1 = full size). Pins never fold away: zoomed out
 * over all of Manhattan they shrink to small dots in their score color, close in they're
 * full icons with names.
 */
export function pinScale(zoom: number): number {
  return Math.max(0.4, Math.min(1, 0.4 + (zoom - 11.6) * 0.21));
}
