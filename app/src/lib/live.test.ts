/// <reference types="node" />
// The live data layer's pure rules (data/live): outbox failures, photo links, paged reads.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { LINK_SECONDS, fresh, isLocal, toSign, type Link } from './links.ts';
import { MAX_PAGES, PAGE, chunks, readAll, readChunks } from './paging.ts';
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

describe('photo links (S-09)', () => {
  const now = 5_000_000_000;
  const day = LINK_SECONDS * 1000;
  it('last about a day', () => {
    assert.ok(LINK_SECONDS <= 24 * 60 * 60, 'a link someone kept works for a day at most after a block');
  });
  it('are re-signed once under half their life, so a friend’s photo never goes stale', () => {
    const links = new Map<string, Link>([
      ['a/new.jpg', { url: 'https://x/a', expiresAt: now + day }],
      ['a/half.jpg', { url: 'https://x/b', expiresAt: now + day / 2 - 1 }],
      ['a/gone.jpg', { url: 'https://x/c', expiresAt: now - 1 }],
      ['a/mine.jpg', { url: 'photos/mine.jpg', expiresAt: Infinity }],
    ]);
    assert.deepEqual(toSign(['a/new.jpg', 'a/half.jpg', 'a/gone.jpg', 'a/mine.jpg', 'a/never.jpg', 'a/never.jpg', null, undefined], links, now), [
      'a/half.jpg',
      'a/gone.jpg',
      'a/never.jpg',
    ]);
    assert.equal(fresh(links.get('a/new.jpg'), now + day / 2 + 1), false, 'a link signed a week ago would have been kept forever');
  });
  it('tell a copy on this phone from a link', () => {
    assert.equal(isLocal('photos/x.jpg'), true);
    assert.equal(isLocal('data:image/jpeg;base64,AAA'), true);
    assert.equal(isLocal('https://trtx.supabase.co/storage/v1/object/sign/photos/a.jpg?token=t'), false);
  });
});

describe('paged reads (S-13)', () => {
  // A fake API: `rows` in key order, at most `cap` per response, like PostgREST's max rows.
  const api = (rows: number[], cap = 1000) => {
    let calls = 0;
    const page = async (after: number | null, size = PAGE) => {
      calls++;
      return { data: rows.filter((r) => after === null || r > after).slice(0, Math.min(size, cap)), error: null };
    };
    return { page, calls: () => calls };
  };
  const many = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

  it('one response stops at the cap; pages get every row once', async () => {
    const { page } = api(many(1203));
    assert.equal((await page(null, 5000)).data.length, 1000, 'what sync did before: 203 of a friend’s places gone');
    const all = await readAll<number>((after) => page(after));
    assert.equal(all.error, null);
    assert.deepEqual(all.data, many(1203));
  });
  it('stops on a short page, and on an exact multiple after one empty page', async () => {
    const a = api(many(1000));
    assert.equal((await readAll<number>((after) => a.page(after))).data.length, 1000);
    assert.equal(a.calls(), 3);
    const b = api(many(3));
    assert.deepEqual((await readAll<number>((after) => b.page(after))).data, [1, 2, 3]);
    assert.equal(b.calls(), 1);
  });
  it('the first error stops it', async () => {
    let n = 0;
    const r = await readAll<number>(async (after) => (++n === 2 ? { data: null, error: 'offline' } : { data: many(PAGE).map((x) => x + (after ?? 0)), error: null }));
    assert.equal(r.error, 'offline');
  });
  it('never loops forever', async () => {
    let n = 0;
    await readAll<number>(async () => (n++, { data: many(PAGE), error: null }));
    assert.equal(n, MAX_PAGES);
  });
  it('long id lists go out in chunks', async () => {
    assert.deepEqual(chunks([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
    assert.deepEqual(chunks([], 2), []);
    const got = await readChunks(many(1203), 500, async (ids) => ({ data: ids.map((i) => i * 10), error: null }));
    assert.equal(got.data.length, 1203);
    const none = await readChunks([], 500, async () => ({ data: [1], error: null }));
    assert.deepEqual(none, { data: [], error: null });
    const bad = await readChunks(many(4), 2, async (ids) => (ids[0] === 3 ? { data: null, error: 'x' } : { data: ids, error: null }));
    assert.equal(bad.error, 'x');
  });
});
