/// <reference types="node" />
// The live data layer's pure rules (data/live): outbox failures, photo links, paged reads.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { GIVE_UP_AFTER_MS, MAX_TRIES, classify, countTry, shouldGiveUp } from './outbox.ts';

describe('outbox (S-14)', () => {
  it('waits on no answer or an expired session, without counting', () => {
    assert.equal(classify({ message: 'TypeError: Network request failed', code: '' }), 'offline');
    assert.equal(classify({ message: 'Failed to fetch' }), 'offline');
    assert.equal(classify({ message: 'JWT expired', code: 'PGRST301' }), 'offline');
    assert.equal(classify({ message: 'jwt expired', status: 400 }), 'offline');
    assert.equal(classify({ message: 'nope', status: 401 }), 'offline');
    assert.equal(classify({}), 'offline');
  });
  it('retries server trouble, and counts it', () => {
    assert.equal(classify({ message: 'Internal Server Error', status: 500 }), 'retry');
    assert.equal(classify({ message: 'bad gateway', status: 502, code: 'x' }), 'retry');
    assert.equal(classify({ message: 'slow down', status: 429 }), 'retry');
    assert.equal(classify({ message: 'request', status: 408 }), 'retry');
  });
  it('a photo the server refuses is final, not a retry forever', () => {
    assert.equal(classify({ message: 'The object exceeded the maximum allowed size', status: 413 }), 'reject');
    assert.equal(classify({ message: 'new row violates row-level security policy', status: 403 }), 'reject');
    assert.equal(classify({ message: 'mime type image/heic is not supported', status: 415 }), 'reject');
    assert.equal(classify({ message: 'invalid input value for enum', code: '22P02' }), 'reject');
    assert.equal(classify({ message: 'not your photo', code: 'P0001', status: 400 }), 'reject');
  });
  it('gives up only after enough tries spread over a day', () => {
    const t0 = 1_000_000;
    let t = {};
    for (let i = 0; i < MAX_TRIES; i++) t = countTry(t, t0 + i * 60_000);
    assert.deepEqual(t, { tries: MAX_TRIES, failedAt: t0 });
    assert.equal(shouldGiveUp(t, t0 + 60 * 60_000), false, 'an hour-long outage drops nothing');
    assert.equal(shouldGiveUp(t, t0 + GIVE_UP_AFTER_MS), true);
    assert.equal(shouldGiveUp({ tries: 2, failedAt: t0 }, t0 + 10 * GIVE_UP_AFTER_MS), false, 'a few tries over many days: keep trying');
    assert.equal(shouldGiveUp({}, t0), false);
  });
});
