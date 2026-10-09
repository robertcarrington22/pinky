// Places in common + taste match between two people.
// Reference implementation for tests and mock mode. The live app reads these
// numbers from the `overlap` RPC; keep the SQL in supabase/migrations in sync.

export const CITY_MEAN = 7;
const MEAN_SHRINK = 2; // pseudo-ratings pulling a person's mean toward CITY_MEAN
const DIFF_SCALE = 4; // mean centered difference that maps to 0%
const MATCH_SHRINK = 3; // pseudo-places pulling the match toward 50%
export const MIN_SHARED = 3;

/** A person's average score, shrunk toward the city mean when they have few scores. */
export function shrunkMean(scores: number[], k = MEAN_SHRINK): number {
  const sum = scores.reduce((a, b) => a + b, 0);
  return (sum + k * CITY_MEAN) / (scores.length + k);
}

export type Overlap = { inCommon: number; match: number | null };

/**
 * Taste match compares opinions relative to each person's own average, so a
 * generous scorer and a harsh one who agree on order still match. A random
 * pair lands near 50%; identical taste approaches 100%.
 */
export function overlap(a: Map<string, number>, b: Map<string, number>): Overlap {
  const meanA = shrunkMean([...a.values()]);
  const meanB = shrunkMean([...b.values()]);
  let n = 0;
  let diff = 0;
  for (const [placeId, sa] of a) {
    const sb = b.get(placeId);
    if (sb === undefined) continue;
    n += 1;
    diff += Math.abs(sa - meanA - (sb - meanB));
  }
  if (n < MIN_SHARED) return { inCommon: n, match: null };
  const raw = Math.max(0, Math.min(1, 1 - diff / n / DIFF_SCALE));
  const shrunk = 0.5 + ((raw - 0.5) * n) / (n + MATCH_SHRINK);
  return { inCommon: n, match: Math.round(shrunk * 100) };
}

/** The match as words, for a sentence about two people ("you mostly agree"). */
export function agreement(match: number | null): string | null {
  if (match === null) return null;
  if (match >= 85) return 'agree on almost everything';
  if (match >= 70) return 'mostly agree';
  if (match >= 55) return 'agree about half the time';
  return 'rarely agree';
}
