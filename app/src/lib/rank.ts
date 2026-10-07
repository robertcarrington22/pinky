// Leaderboard math. Reference implementation for tests and mock mode only:
// the live leaderboard is computed in SQL (supabase/migrations, `leaderboard_*`)
// and the client never ranks places itself.

import { CITY_MEAN, shrunkMean } from './taste.ts';

export type Rater = {
  /** Every score this person has given, used to estimate their personal bias. */
  allScores: number[];
  eligible: boolean;
};

export type Rating = { rater: Rater; score: number; verified: boolean };

export const PRIOR_WEIGHT = 5; // m in the Bayesian average
const BIAS_SHRINK = 5; // pseudo-ratings before we trust a rater's personal bias

/**
 * rank = (Σ w·s' + m·C) / (Σ w + m)
 *   s' = score minus the rater's (shrunk) personal bias
 *   w  = 1 if scored near the place, 0.5 otherwise; 0 if the rater isn't eligible
 */
export function rankScore(ratings: Rating[], cityMean = CITY_MEAN, m = PRIOR_WEIGHT): number {
  let num = m * cityMean;
  let den = m;
  for (const r of ratings) {
    if (!r.rater.eligible) continue;
    const w = r.verified ? 1 : 0.5;
    const bias = shrunkMean(r.rater.allScores, BIAS_SHRINK) - cityMean;
    num += w * (r.score - bias);
    den += w;
  }
  return num / den;
}

export function eligibleCount(ratings: Rating[]): number {
  return ratings.filter((r) => r.rater.eligible).length;
}
