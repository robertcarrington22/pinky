// Outbox rules for data/live/remote.ts: which failures wait for another try and which are
// final, and when a change that keeps failing is given up on, so one bad change can't hold
// the queue (and with it every refresh of the map) for good. docs/SECURITY.md S-14.

/** What the API handed back: a PostgREST or Storage error, plus the HTTP status if known. */
export type Failure = { message?: string; code?: string; status?: number };

/**
 * offline: no answer, or the session needs refreshing. Wait; it doesn't count as a try.
 * retry: the server answered with trouble it may get over (5xx, 408, 429). Counts as a try.
 * reject: the server said no for good (a bad value, a refused photo). Don't send it again.
 */
export type Verdict = 'offline' | 'retry' | 'reject';

const SESSION = /jwt|token/i;
const NETWORK = /fetch|network|timeout|timed out|abort/i;

export function classify(e: Failure): Verdict {
  const msg = e.message ?? '';
  const status = e.status ?? 0;
  if (NETWORK.test(msg) || SESSION.test(msg) || status === 401) return 'offline';
  if (status >= 500 || status === 408 || status === 429) return 'retry';
  if (status >= 400) return 'reject';
  // No status: PostgREST errors carry a code (a database answer); none means no answer.
  return e.code ? 'reject' : 'offline';
}

/** Tries before giving up, and the least time they must span (so an outage never drops anything). */
export const MAX_TRIES = 8;
export const GIVE_UP_AFTER_MS = 24 * 60 * 60 * 1000;

/** Kept on each queued change: counted tries and when the first one failed. */
export type Tries = { tries?: number; failedAt?: number };

export function countTry(t: Tries, now: number): Required<Tries> {
  return { tries: (t.tries ?? 0) + 1, failedAt: t.failedAt ?? now };
}

export function shouldGiveUp(t: Tries, now: number): boolean {
  return (t.tries ?? 0) >= MAX_TRIES && t.failedAt !== undefined && now - t.failedAt >= GIVE_UP_AFTER_MS;
}
