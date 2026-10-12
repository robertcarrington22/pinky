// Scores run 0.0–10.0 in tenths (you slide to 8.7). The words answer back while you slide.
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
  // The word for the whole number you've reached: 8.7 is still "great", 9.0 is "obsessed".
  return WORDS[Math.floor(clampScore(score) + 1e-9)];
}

/** 0–10, rounded to a tenth. */
export function clampScore(score: number): number {
  return Math.max(0, Math.min(10, Math.round(score * 10) / 10));
}

/** "9", "8.7": whole scores stay whole, others show their tenth. */
export function formatScore(score: number): string {
  const s = clampScore(score);
  return Number.isInteger(s) ? String(s) : s.toFixed(1);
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
 * How big a pin draws at this zoom (1 = full size). Pins never fold away, and never lose
 * their icon (Robert, Oct 12, 2026: you should tell a bar from a butcher at any zoom):
 * zoomed out over all of Manhattan they shrink to about two thirds, close in they're full
 * size with names.
 */
export const PIN_MIN_SCALE = 0.68;
export function pinScale(zoom: number): number {
  return Math.max(PIN_MIN_SCALE, Math.min(1, PIN_MIN_SCALE + (zoom - 11.6) * 0.135));
}
