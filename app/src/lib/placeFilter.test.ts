/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { activeCount, choices, clearGroup, filterPlaces, filterRows, matches, NO_FILTER, toggle, type PlaceFilter } from './placeFilter.ts';
import type { Category, Place, Visit } from './types.ts';

const place = (id: string, hood: string, category: Category = 'food'): Place => ({ id, name: id, category, coord: { latitude: 40.7, longitude: -74 }, neighborhoodId: hood });
const visit = (userId: string, placeId: string, o: Partial<Visit> = {}): Visit => ({
  userId,
  placeId,
  status: 'been',
  score: 8,
  visitCount: 1,
  firstVisitedOn: '2026-10-01',
  updatedAt: '2026-10-01T00:00:00Z',
  ...o,
});

const PLACES = new Map(
  [
    place('lucali', 'carroll'),
    place('lindustrie', 'wburg'),
    place('thaidiner', 'nolita'),
    place('devocion', 'wburg', 'coffee'),
    place('uglybaby', 'carroll'),
  ].map((p) => [p.id, p]),
);
const CUISINE: Record<string, string> = { lucali: 'Pizza', lindustrie: 'Pizza', thaidiner: 'Thai', devocion: 'Coffee', uglybaby: 'Thai' };
const OPEN: Record<string, boolean | null> = { lucali: true, lindustrie: true, thaidiner: false, devocion: null, uglybaby: true };
const VISITS: Visit[] = [
  visit('me', 'lucali', { score: 9.4, firstVisitedOn: '2026-07-01', priceLevel: 2 }),
  visit('me', 'lindustrie', { score: 8.8, firstVisitedOn: '2026-09-01', priceLevel: 1 }),
  visit('me', 'thaidiner', { score: 7.2, firstVisitedOn: '2026-11-28', priceLevel: 2 }),
  visit('me', 'devocion', { score: 8.1, firstVisitedOn: '2026-11-30', priceLevel: 1 }),
  visit('me', 'uglybaby', { status: 'want', score: null, firstVisitedOn: null, listedOn: '2026-11-01' }),
  visit('maya', 'lucali', { score: 9.0 }),
  visit('maya', 'thaidiner', { score: 8.5 }),
  visit('sam', 'lindustrie', { score: 9.1 }),
  visit('sam', 'uglybaby', { score: 9.3 }),
  visit('sam', 'devocion', { status: 'want', score: null }),
];
const rows = filterRows('me', VISITS, PLACES, (p) => CUISINE[p.id], (p) => OPEN[p.id]);
const ids = (f: PlaceFilter, sort: 'newest' | 'best' = 'newest') => filterPlaces(rows, f, sort).map((r) => r.place.id);

describe('placeFilter', () => {
  it('builds one row per place of yours, with the friends who have been (not listed)', () => {
    assert.equal(rows.length, 5);
    const dev = rows.find((r) => r.place.id === 'devocion')!;
    assert.deepEqual(dev.friends, []);
    assert.deepEqual(rows.find((r) => r.place.id === 'uglybaby')!.on, '2026-11-01');
  });

  it('shows places you have been by default, newest first', () => {
    assert.deepEqual(ids(NO_FILTER), ['devocion', 'thaidiner', 'lindustrie', 'lucali']);
    assert.deepEqual(ids(NO_FILTER, 'best'), ['lucali', 'lindustrie', 'devocion', 'thaidiner']);
  });

  it('To try sorts Best by what friends gave it', () => {
    assert.deepEqual(ids({ ...NO_FILTER, status: 'want' }, 'best'), ['uglybaby']);
  });

  it('picks in one group widen it; groups narrow each other', () => {
    let f = toggle(NO_FILTER, 'cuisine', 'Pizza');
    f = toggle(f, 'cuisine', 'Thai');
    assert.deepEqual(ids(f), ['thaidiner', 'lindustrie', 'lucali']);
    f = toggle(f, 'hood', 'wburg');
    assert.deepEqual(ids(f), ['lindustrie']);
    assert.deepEqual(ids(toggle(f, 'hood', 'wburg')), ['thaidiner', 'lindustrie', 'lucali']);
  });

  it('Open now keeps only places we know are open', () => {
    assert.deepEqual(ids({ ...NO_FILTER, openNow: true }), ['lindustrie', 'lucali']);
  });

  it('score is one step at a time and only counts for places you have been', () => {
    let f = toggle(NO_FILTER, 'score', 9);
    assert.deepEqual(ids(f), ['lucali']);
    f = toggle(f, 'score', 8);
    assert.equal(f.score, 8);
    assert.deepEqual(ids(f), ['devocion', 'lindustrie', 'lucali']);
    // Switching to To try sets the score aside instead of hiding everything.
    assert.deepEqual(ids({ ...f, status: 'want' }), ['uglybaby']);
    assert.equal(activeCount({ ...f, status: 'want' }), 1);
  });

  it('price and friends went', () => {
    assert.deepEqual(ids(toggle(NO_FILTER, 'price', 1)), ['devocion', 'lindustrie']);
    assert.deepEqual(ids(toggle(NO_FILTER, 'friends', 'maya')), ['thaidiner', 'lucali']);
    assert.deepEqual(ids(toggle(toggle(NO_FILTER, 'friends', 'maya'), 'friends', 'sam')), ['thaidiner', 'lindustrie', 'lucali']);
  });

  it('counts each option with the other groups applied and hides empty ones', () => {
    const f = toggle(NO_FILTER, 'hood', 'wburg');
    assert.deepEqual(choices(rows, f, 'cuisine'), [
      { value: 'Coffee', count: 1 },
      { value: 'Pizza', count: 1 },
    ]);
    // Its own group ignores itself, so you can add a second neighborhood.
    assert.deepEqual(
      choices(rows, f, 'hood').map((c) => c.value),
      ['wburg', 'carroll', 'nolita'],
    );
    assert.deepEqual(choices(rows, NO_FILTER, 'score'), [
      { value: 9, count: 1 },
      { value: 8, count: 3 },
      { value: 7, count: 4 },
    ]);
    assert.deepEqual(choices(rows, NO_FILTER, 'price'), [
      { value: 1, count: 2 },
      { value: 2, count: 2 },
    ]);
    assert.deepEqual(choices(rows, NO_FILTER, 'friends'), [
      { value: 'maya', count: 2 },
      { value: 'sam', count: 1 },
    ]);
  });

  it('counts what you set and clears a group', () => {
    assert.equal(activeCount(NO_FILTER), 0);
    const f = toggle(toggle({ ...NO_FILTER, openNow: true }, 'cuisine', 'Pizza'), 'cuisine', 'Thai');
    assert.equal(activeCount(f), 2);
    assert.deepEqual(clearGroup(f, 'cuisine').cuisine, []);
    assert.equal(matches(rows[0], NO_FILTER), true);
  });
});
