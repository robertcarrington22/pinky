/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DWELL_MS, MAX_REGIONS, REGION_M, dueArrivals, onRegionEvent, regionsToWatch } from './arrivals.ts';
import { AREA_ZOOM, BOROUGH_ZOOM, bubbleSize, bubbleTier, bubblesBy, mergeOverlapping, nextTierZoom } from './bubbles.ts';
import { weekLabel } from './dates.ts';
import { centerCrop, isStoredPhoto } from './photo.ts';
import { edgesOfMap, friendsAt, friendsFeed, friendsThisWeek, greeting, rememberThis, sortToTry, toTry, tonightAsk, waitingForScore, type TryItem } from './home.ts';
import { labelWidth, placeLabels } from './declutter.ts';
import { BUBBLE_ZOOM, distanceM, longitudeDeltaForZoom, toScreen, zoomFromLongitudeDelta, zoomToFit } from './geo.ts';
import { contrast, heat, heatText, luminance } from './heat.ts';
import { KINDS, KIND_IDS, kindFromName, kindIcon } from './kinds.ts';
import { visibleLabels } from './labels.ts';
import { itemsForLens, scoresFor } from './lens.ts';
import { formatMiles, listView } from './list.ts';
import { bubbleGroup, inNyc, neighborhoodAt, scopeFor, scopeForView } from './neighborhoods.ts';
import { streetAddress } from './address.ts';
import { categoryFromOsm, classifyOsm, formatDistance, holdReachM, mergeNearby, samePlace } from './poi.ts';
import { rankScore, type Rater } from './rank.ts';
import { applePriority, clampScore, formatScore, labelPriority, pinScale, scoreWord } from './score.ts';
import { guessCategory, highlight, searchPeople, searchPlaces } from './search.ts';
import { goWithText, inviteText, planText, referText, thanksText } from './share.ts';
import { buildSnapshot } from './snapshot.ts';
import { agreement, overlap } from './taste.ts';
import { putBack, takePlace } from './undo.ts';
import { PICK_SCORE, friendsPicks } from './picks.ts';
import { editDistance, fitsType, parseQuery, withoutTag } from './query.ts';
import { placeYoureAt } from './youreAt.ts';
import { addSend, answerSend, cleanNote, completeSends, names, sentTo, sentToYou, theyWent } from './sends.ts';
import { expertLine, whoKnows } from './experts.ts';
import { insightLine, mockInsights, mockTrending } from './insights.ts';
import { lastMonth, monthRecap, showRecapCard } from './recap.ts';
import { namesList, planCandidates, planShareText } from './plan.ts';
import { momentDay, pickPlace, toMoments, withoutRoutine } from './moments.ts';
import { cleanTitle, listShareText, listsWith, slugFrom, toggled } from './lists.ts';
import { clock, hoursAt, hoursLine, openLate, openNowLabel, parseHours, whenIn } from './hours.ts';
import { bestFirst, fromMapsLink, hoodMentioned, namesInCaption, parseShared, savedNote, sourceOf } from './shared.ts';
import { count } from './words.ts';
import { HASH_PREFIX, batches, contactKeys, normalizeEmail, normalizePhone } from './contacts.ts';
import { createHash } from 'node:crypto';
import type { Neighborhood, Place, PlaceList, Send, Thought, Visit } from './types.ts';

describe('score', () => {
  it('answers back with a word', () => {
    assert.equal(scoreWord(0), 'never again');
    assert.equal(scoreWord(9), 'obsessed');
    assert.equal(scoreWord(10), 'perfect');
    assert.equal(scoreWord(null), 'want to go');
    assert.equal(scoreWord(14), 'perfect');
  });
  it('favorites and shared places outrank the rest', () => {
    assert.ok(labelPriority({ score: 9 }) > labelPriority({ score: 3 }));
    assert.ok(labelPriority({ score: 5, shared: true }) > labelPriority({ score: 10 }));
    assert.equal(applePriority(labelPriority({ score: 10 })), 'required');
    assert.equal(applePriority(labelPriority({ score: 2 })), 'low');
  });
});

describe('heat scale', () => {
  it('reds get darker as scores rise; blues get lighter as scores fall', () => {
    for (let s = 7; s <= 10; s++) assert.ok(luminance(heat(s).fill) < luminance(heat(s - 1).fill), `red ${s}`);
    for (let s = 0; s < 4; s++) assert.ok(luminance(heat(s).fill) > luminance(heat(s + 1).fill), `blue ${s}`);
  });
  it('keeps the category glyph readable on every step', () => {
    for (let s = 0; s <= 10; s++) assert.ok(contrast(heat(s).fill, heat(s).ink) >= 3, `score ${s}: ${contrast(heat(s).fill, heat(s).ink)}`);
  });
  it('clamps out-of-range scores', () => {
    assert.deepEqual(heat(14), heat(10));
    assert.deepEqual(heat(-2), heat(0));
  });
});

describe('taste match', () => {
  const m = (pairs: [string, number][]) => new Map(pairs);
  it('is null under 3 shared places', () => {
    assert.deepEqual(overlap(m([['a', 9], ['b', 8]]), m([['a', 9], ['b', 8]])), { inCommon: 2, match: null });
  });
  it('rewards agreement on order even when one person scores harsher', () => {
    const generous = m([['a', 10], ['b', 9], ['c', 8], ['d', 10], ['e', 9], ['f', 8], ['g', 10], ['h', 9]]);
    const harsh = m([['a', 8], ['b', 7], ['c', 6], ['d', 8], ['e', 7], ['f', 6], ['g', 8], ['h', 7]]);
    const { inCommon, match } = overlap(generous, harsh);
    assert.equal(inCommon, 8);
    assert.ok(match !== null && match >= 75, `expected high match, got ${match}`);
  });
  it('lands well below for opposite taste', () => {
    const a = m([['a', 10], ['b', 3], ['c', 9], ['d', 2], ['e', 10], ['f', 4]]);
    const b = m([['a', 3], ['b', 10], ['c', 2], ['d', 9], ['e', 4], ['f', 10]]);
    const { match } = overlap(a, b);
    assert.ok(match !== null && match <= 40, `expected low match, got ${match}`);
  });
});

describe('leaderboard math', () => {
  const regular = (mean: number): Rater => ({ allScores: Array(20).fill(mean), eligible: true });
  it('one 10/10 does not beat forty 8.5s', () => {
    const lone = rankScore([{ rater: regular(7), score: 10, verified: true }]);
    const crowd = rankScore(
      Array.from({ length: 40 }, () => ({ rater: regular(7), score: 8.5, verified: true })),
    );
    assert.ok(crowd > lone, `crowd ${crowd} should beat lone ${lone}`);
  });
  it('an account that rates everything 10 adds almost nothing', () => {
    const shill: Rater = { allScores: Array(10).fill(10), eligible: true };
    const base = rankScore([]);
    const boosted = rankScore(Array.from({ length: 5 }, () => ({ rater: shill, score: 10, verified: false })));
    assert.ok(boosted - base < 0.6, `shills moved rank by ${boosted - base}`);
  });
  it('ignores ineligible raters', () => {
    const fresh: Rater = { allScores: [10], eligible: false };
    assert.equal(rankScore([{ rater: fresh, score: 10, verified: true }]), rankScore([]));
  });
});

describe('geo + neighborhoods', () => {
  it('measures distance', () => {
    const d = distanceM({ latitude: 40.7142, longitude: -73.9585 }, { latitude: 40.7302, longitude: -73.954 });
    assert.ok(d > 1700 && d < 1900, String(d));
  });
  it('round-trips zoom', () => {
    assert.ok(Math.abs(zoomFromLongitudeDelta(longitudeDeltaForZoom(14)) - 14) < 1e-9);
  });
  it('names real places the way New Yorkers do', () => {
    const cases: [string, number, number, string][] = [
      ['Da Gennaro, 129 Mulberry St', 40.7189, -73.9976, 'Little Italy'],
      ['Nom Wah, 13 Doyers St', 40.7144, -73.9981, 'Chinatown'],
      ['Prince Street Pizza', 40.7231, -73.9945, 'Nolita'],
      ['Lucali, 575 Henry St', 40.68182, -74.00035, 'Carroll Gardens'],
      ['Bemelmans, 35 E 76th St', 40.7741, -73.9634, 'Upper East Side'],
      ["Katz's, 205 E Houston St", 40.7223, -73.9874, 'Lower East Side'],
      ['Via Carota, 51 Grove St', 40.7334, -74.0035, 'West Village'],
      ["Joe's Pizza, 7 Carmine St", 40.7305, -74.0021, 'West Village'], // just west of 6th Ave
      ['Devoción, 69 Grand St', 40.716, -73.9647, 'Williamsburg'],
      ["Juliana's, 19 Old Fulton St", 40.7026, -73.9934, 'DUMBO'],
      ["Henry's End, 44 Henry St", 40.6996, -73.9932, 'Brooklyn Heights'],
      ['Sey Coffee, 18 Grattan St', 40.7057, -73.9316, 'Bushwick'],
      ['House of Yes, 2 Wyckoff Ave', 40.7069, -73.9235, 'Bushwick'],
      ['Elsewhere, 599 Johnson Ave', 40.7095, -73.923, 'Bushwick'],
      ['Grand St and Morgan Ave', 40.7136, -73.933, 'East Williamsburg'],
      ["Sahadi's, 187 Atlantic Ave", 40.6905, -73.9937, 'Brooklyn Heights'],
      ['Taverna Kyclades, Ditmars Blvd', 40.7742, -73.9083, 'Astoria'],
      ["Mike's Deli, Arthur Ave", 40.855, -73.8879, 'Belmont'],
      ['Enoteca Maria, Hyatt St', 40.6436, -74.0773, 'St. George'],
      ['Sheep Meadow', 40.7716, -73.975, 'Central Park'],
    ];
    for (const [label, latitude, longitude, name] of cases) {
      assert.equal(neighborhoodAt({ latitude, longitude })?.name, name, label);
    }
    assert.equal(neighborhoodAt({ latitude: 40.5, longitude: -73.5 }), undefined); // ocean
  });
  it('never crosses the East River', () => {
    assert.equal(neighborhoodAt({ latitude: 40.7146, longitude: -73.968 })?.borough, 'Brooklyn'); // Domino Park
    assert.equal(neighborhoodAt({ latitude: 40.7139, longitude: -73.9762 })?.borough, 'Manhattan'); // East River Park
  });
});

describe('bubbles', () => {
  const at = (id: string, group: string, category: Place['category'], highlight = false) => ({
    id,
    group,
    name: group,
    category,
    coord: { latitude: 40.7, longitude: -73.9 },
    highlight,
  });
  it('groups with dominant category icons', () => {
    const b = bubblesBy([
      at('1', 'gp', 'coffee'),
      at('2', 'gp', 'coffee', true),
      at('3', 'gp', 'bar'),
      at('4', 'gp', 'food'),
      at('5', 'gp', 'park'),
      at('6', 'les', 'bar'),
    ]);
    assert.equal(b[0].key, 'gp');
    assert.equal(b[0].count, 5);
    assert.equal(b[0].highlightCount, 1);
    assert.deepEqual(b[0].topCategories, ['coffee', 'bar', 'food']);
    assert.equal(b[1].count, 1);
  });
  it('grows gently', () => {
    assert.equal(bubbleSize(1), 30);
    assert.ok(bubbleSize(25) < 2 * bubbleSize(1));
  });
  it('tiers by zoom: boroughs, then neighborhoods, then micro-neighborhoods', () => {
    assert.equal(bubbleTier(10.5), 'borough');
    assert.equal(bubbleTier(12.4), 'area');
    assert.equal(bubbleTier(13.8), 'hood');
    assert.ok(nextTierZoom('area', BUBBLE_ZOOM) > AREA_ZOOM && nextTierZoom('hood', BUBBLE_ZOOM) > BUBBLE_ZOOM);
    assert.ok(BOROUGH_ZOOM < AREA_ZOOM && AREA_ZOOM < BUBBLE_ZOOM);
  });
  it('knows the East Village holds Alphabet City', () => {
    const av = neighborhoodAt({ latitude: 40.7255, longitude: -73.9787 })!; // Avenue B & 7th
    assert.equal(av.name, 'Alphabet City');
    assert.deepEqual(bubbleGroup(av.id, 'area'), { group: 'Manhattan:East Village', name: 'East Village' });
    assert.equal(bubbleGroup(av.id, 'borough').name, 'Manhattan');
    assert.equal(neighborhoodAt({ latitude: 40.7465, longitude: -74.0014 })?.name, 'Chelsea'); // 9th Ave & 23rd
  });
  const near = (id: string, group: string, parent: string, lat: number, lng: number) => ({
    id,
    group,
    name: group,
    parent,
    category: 'bar' as const,
    coord: { latitude: lat, longitude: lng },
  });
  it('folds overlapping bubbles when zoomed out and splits them when zoomed in', () => {
    const items = [
      near('1', 'East Village', 'Manhattan', 40.7268, -73.9838),
      near('2', 'East Village', 'Manhattan', 40.7268, -73.9838),
      near('3', 'Lower East Side', 'Manhattan', 40.7183, -73.9878),
      near('4', 'Astoria', 'Queens', 40.768, -73.92),
    ];
    const city = mergeOverlapping(bubblesBy(items), 11.5);
    assert.equal(city.length, 2);
    assert.equal(city[0].key, 'East Village');
    assert.equal(city[0].count, 3);
    assert.deepEqual(city[0].absorbed, ['Lower East Side']);
    const close = mergeOverlapping(bubblesBy(items), 14.5);
    assert.equal(close.length, 3);
    assert.equal(close[0].label, 'East Village');
  });
  it('a fold of siblings takes their parent name, not "+1"', () => {
    const items = [
      near('1', 'Alphabet City', 'East Village', 40.7255, -73.9787),
      near('2', 'Alphabet City', 'East Village', 40.7255, -73.9787),
      near('3', 'East Village', 'East Village', 40.7275, -73.9850),
    ];
    assert.equal(mergeOverlapping(bubblesBy(items), 13.2)[0].label, 'East Village');
    const mixed = [...items, near('4', 'Nolita', 'SoHo', 40.7236, -73.9822)];
    assert.match(mergeOverlapping(bubblesBy(mixed), 12)[0].label, /\+\d$/);
  });
});

describe('labels', () => {
  it('higher priority wins a collision; far labels both show', () => {
    const shown = visibleLabels([
      { id: 'low', x: 0, y: 0, width: 80, height: 16, priority: 10 },
      { id: 'high', x: 20, y: 4, width: 80, height: 16, priority: 90 },
      { id: 'far', x: 300, y: 300, width: 80, height: 16, priority: 1 },
    ]);
    assert.deepEqual([...shown].sort(), ['far', 'high']);
  });
});

describe('search', () => {
  const places: Place[] = [
    { id: 'p1', name: 'Attaboy', category: 'bar', coord: { latitude: 0, longitude: 0 }, neighborhoodId: 'les' },
    { id: 'p2', name: 'Devoción', category: 'coffee', coord: { latitude: 0, longitude: 0 }, neighborhoodId: 'wburg' },
  ];
  const thoughts: Thought[] = [
    { id: 't', userId: 'me', placeId: 'p1', visitedOn: '2026-07-02', body: 'No menu, tell them a vibe. Red booth in the back.', shared: false },
  ];
  it('finds a place by what you wrote', () => {
    const [hit] = searchPlaces('red booth', places, thoughts);
    assert.equal(hit.placeId, 'p1');
    assert.equal(hit.via, 'thought');
    assert.equal(hit.snippet?.match, 'Red booth');
  });
  it('matches names ignoring accents', () => {
    assert.equal(searchPlaces('devocion', places, thoughts)[0].placeId, 'p2');
  });
  it('bolds what you typed, ignoring accents and case', () => {
    assert.deepEqual(highlight('Lucali', 'luc'), { before: '', match: 'Luc', after: 'ali' });
    assert.deepEqual(highlight('Café Grumpy', 'cafe'), { before: '', match: 'Café', after: ' Grumpy' });
    assert.deepEqual(highlight("Joe's Pizza", 'pizza'), { before: "Joe's ", match: 'Pizza', after: '' });
    assert.deepEqual(highlight('Lucali', 'lucalli'), { before: 'Lucali', match: '', after: '' }); // fuzzy hit
  });
  it('guesses category from the name', () => {
    assert.equal(guessCategory('Joe Coffee'), 'coffee');
    assert.equal(guessCategory("Joe's Pizza"), 'food');
    assert.equal(guessCategory('the good bench at Domino Park'), 'park');
    assert.equal(guessCategory('Lucali'), 'other');
  });
});

describe("what's here", () => {
  const at = { latitude: 40.7184, longitude: -73.9883 };
  const known: Place[] = [
    { id: 'dhamaka', name: 'Dhamaka', category: 'food', coord: { latitude: 40.7184, longitude: -73.9883 }, neighborhoodId: 'les' },
    { id: 'far', name: 'Far Away', category: 'bar', coord: { latitude: 40.73, longitude: -73.98 }, neighborhoodId: 'ev' },
  ];
  const dir = [
    { id: 'osm:node/1', name: 'DHAMAKA', category: 'food' as const, coord: { latitude: 40.71845, longitude: -73.98835 } },
    { id: 'osm:node/2', name: 'Essex Market', category: 'shop' as const, coord: { latitude: 40.7187, longitude: -73.9879 } },
    { id: 'osm:node/3', name: 'Too Far Deli', category: 'food' as const, coord: { latitude: 40.722, longitude: -73.988 } },
  ];
  it('puts known places first, collapses duplicates by name, drops far ones', () => {
    const got = mergeNearby(at, known, dir);
    assert.deepEqual(got.map((p) => p.id), ['dhamaka', 'osm:node/2']);
    assert.equal(got[0].placeId, 'dhamaka');
  });
  it('stays within ~100 ft when three places are that close, widens otherwise', () => {
    const ring = (id: string, dLat: number) => ({ id, name: id, category: 'food' as const, coord: { latitude: at.latitude + dLat, longitude: at.longitude } });
    const close = [ring('a', 0.0001), ring('b', 0.0002), ring('c', 0.00025), ring('far', 0.0006)]; // 11, 22, 28, 67 m
    assert.deepEqual(mergeNearby(at, [], close).map((p) => p.id), ['a', 'b', 'c']);
    assert.deepEqual(mergeNearby(at, [], [close[0], close[3]]).map((p) => p.id), ['a', 'far']);
  });
  it('reaches a fingertip at the zoom you held at, notable places first from further out', () => {
    assert.equal(Math.round(holdReachM(17, at.latitude)), 20); // street level: floor
    assert.ok(Math.abs(holdReachM(15, at.latitude) - 79) < 2); // a few blocks up
    assert.equal(holdReachM(11, at.latitude), 250); // capped
    const ring = (id: string, dLat: number, tier?: number) => ({ id, name: id, category: 'food' as const, tier, coord: { latitude: at.latitude + dLat, longitude: at.longitude } });
    const pois = [ring('near', 0.0001), ring('mid', 0.0003), ring('notable', 0.0006, 3), ring('x', 0.0004), ring('y', 0.00045), ring('z', 0.0005), ring('w', 0.00055)];
    const far = mergeNearby(at, [], pois, 80);
    assert.equal(far.length, 6);
    assert.equal(far[0].id, 'notable');
    assert.equal(far[1].id, 'near');
    assert.equal(mergeNearby(at, [], pois, 30)[0].id, 'near'); // street level stays nearest first
  });
  it('maps OSM tags to categories', () => {
    assert.equal(categoryFromOsm({ amenity: 'cafe' }), 'coffee');
    assert.equal(categoryFromOsm({ shop: 'bakery' }), 'food');
    assert.equal(categoryFromOsm({ shop: 'books' }), 'shop');
    assert.equal(categoryFromOsm({ leisure: 'park' }), 'park');
    assert.equal(categoryFromOsm({ amenity: 'bank' }), undefined);
    assert.deepEqual(classifyOsm({ shop: 'butcher' }), { category: 'shop', kind: 'butcher' });
    assert.deepEqual(classifyOsm({ amenity: 'restaurant', name: "Joe's Pizza" }), { category: 'food', kind: 'pizza' });
  });
  it('formats distance', () => {
    assert.equal(formatDistance(5), 'right here');
    assert.equal(formatDistance(14), '50 ft');
    assert.equal(formatDistance(30), '100 ft');
  });
});

describe('auto check-in', () => {
  const p = (id: string, lat: number): Place => ({ id, name: id, category: 'food', coord: { latitude: lat, longitude: -73.99 }, neighborhoodId: 'x' });
  it('watches the nearest 20 list places', () => {
    const many = Array.from({ length: 30 }, (_, i) => p(`p${i}`, 40.7 + i * 0.001));
    const r = regionsToWatch(many, { latitude: 40.729, longitude: -73.99 });
    assert.equal(r.length, MAX_REGIONS);
    assert.equal(r[0].identifier, 'p29');
    assert.ok(r.every((x) => x.radius === REGION_M && x.notifyOnEnter && x.notifyOnExit));
  });
  it('a walk past the door does not count; staying does', () => {
    const t0 = 1_000_000;
    const start = onRegionEvent('enter', 'lucali', undefined, t0);
    assert.equal(start.kind, 'start');
    const pending = start.kind === 'start' ? start.pending : undefined;
    assert.equal(onRegionEvent('exit', 'lucali', pending, t0 + 3 * 60_000).kind, 'cancel');
    assert.deepEqual(onRegionEvent('exit', 'lucali', pending, t0 + DWELL_MS), { kind: 'arrive', placeId: 'lucali' });
    assert.equal(onRegionEvent('enter', 'lucali', pending, t0 + 60_000).kind, 'ignore');
    assert.equal(onRegionEvent('exit', 'lucali', undefined, t0).kind, 'ignore');
  });
  it('opening the app counts places you have been at long enough', () => {
    const now = 5_000_000;
    assert.deepEqual(dueArrivals([{ placeId: 'a', enteredAt: now - DWELL_MS - 1 }, { placeId: 'b', enteredAt: now - 1000 }], now), ['a']);
  });
});

describe('assistant snapshot', () => {
  const pl = (id: string, lat: number, kind?: Place['kind']): Place => ({ id, name: id, category: 'food', coord: { latitude: lat, longitude: -73.99 }, neighborhoodId: 'x', kind });
  const places = new Map([pl('loved', 40.72, 'noodles'), pl('meh', 40.73, 'food' as Place['kind']), pl('fine', 40.74), pl('wish', 40.75), pl('mos', 40.76)].map((p) => [p.id, p]));
  const base = { visitCount: 1, firstVisitedOn: null, updatedAt: '2026-10-01' };
  const visits: Visit[] = [
    { ...base, userId: 'me', placeId: 'fine', status: 'been', score: 6 },
    { ...base, userId: 'me', placeId: 'loved', status: 'been', score: 10 },
    { ...base, userId: 'me', placeId: 'meh', status: 'been', score: 2 },
    { ...base, userId: 'me', placeId: 'wish', status: 'want', score: null },
    { ...base, userId: 'mo', placeId: 'mos', status: 'been', score: 9 },
    { ...base, userId: 'mo', placeId: 'meh', status: 'been', score: 5 },
  ];
  const thoughts: Thought[] = [
    { id: 'a', userId: 'me', placeId: 'loved', visitedOn: '2026-09-01', body: 'old note', shared: false },
    { id: 'b', userId: 'me', placeId: 'loved', visitedOn: '2026-10-03', body: 'get the cacio e pepe', shared: false },
  ];
  const opts = {
    meId: 'me',
    places, visits, thoughts,
    lookingAt: { latitude: 40.714, longitude: -73.958 },
    neighborhood: 'Williamsburg',
    now: new Date(2026, 9, 7, 19, 40),
  };
  const snap = buildSnapshot(opts);
  it('leads with your strongest opinions and their latest comment', () => {
    assert.deepEqual(snap.been.map((b) => b.name), ['loved', 'meh', 'fine']);
    assert.equal(snap.been[0].comment, 'get the cacio e pepe');
  });
  it('includes your list and never friends’ places (the server reads those itself)', () => {
    assert.deepEqual(snap.list.map((l) => l.name), ['wish']);
    assert.equal('friends' in snap, false);
    assert.equal(JSON.stringify(snap).includes('mos'), false);
  });
  it('sends a kind only when it says more than the category', () => {
    assert.deepEqual(snap.been.map((b) => b.kind), ['noodles', undefined, undefined]);
  });
  it('says when and where the map is looking', () => {
    assert.equal(snap.now, 'Wed 7:40 PM');
    assert.equal(snap.looking_at.neighborhood, 'Williamsburg');
  });
  it('sends where you are only when the phone shares it, to ~100 m', () => {
    assert.equal(snap.here, undefined);
    assert.equal(buildSnapshot({ ...opts, here: null }).here, undefined);
    assert.deepEqual(buildSnapshot({ ...opts, here: { latitude: 40.714_567, longitude: -73.958_449 } }).here, { lat: 40.715, lng: -73.958 });
  });
});

describe('your list', () => {
  const pl = (id: string, lat: number): Place => ({ id, name: id, category: 'food', coord: { latitude: lat, longitude: -73.99 }, neighborhoodId: 'x' });
  const places = new Map([pl('near', 40.72), pl('far', 40.78), pl('done', 40.73), pl('plain', 40.74)].map((p) => [p.id, p]));
  const base = { userId: 'me', visitCount: 0, firstVisitedOn: null, updatedAt: '' };
  const visits: Visit[] = [
    { ...base, placeId: 'far', status: 'want', score: null, listedOn: '2026-10-01' },
    { ...base, placeId: 'near', status: 'want', score: null, listedOn: '2026-06-01' },
    { ...base, placeId: 'done', status: 'been', score: 9, listedOn: '2026-06-02', checkedOffOn: '2026-09-12' },
    { ...base, placeId: 'plain', status: 'been', score: 7 }, // never on the list
    { ...base, userId: 'mo', placeId: 'near', status: 'want', score: null },
  ];
  it('nearest sorts by distance from where the map is looking', () => {
    const { toTry } = listView({ meId: 'me', visits, places, sort: 'nearest', from: { latitude: 40.719, longitude: -73.99 } });
    assert.deepEqual(toTry.map((e) => e.place.id), ['near', 'far']);
  });
  it('recent sorts by when it went on the list', () => {
    assert.deepEqual(listView({ meId: 'me', visits, places, sort: 'recent' }).toTry.map((e) => e.place.id), ['far', 'near']);
  });
  it('checked off = been and came from the list; other places stay out', () => {
    assert.deepEqual(listView({ meId: 'me', visits, places, sort: 'recent' }).done.map((e) => e.place.id), ['done']);
  });
  it('formats miles', () => {
    assert.equal(formatMiles(100), 'nearby');
    assert.equal(formatMiles(1609.34 * 0.42), '0.4 mi');
  });
});

describe('lens', () => {
  const place = (id: string): Place => ({ id, name: id, category: 'food', coord: { latitude: 0, longitude: 0 }, neighborhoodId: 'x' });
  const places = new Map(['a', 'b', 'c', 'd'].map((id) => [id, place(id)]));
  const v = (userId: string, placeId: string, score: number | null, status: Visit['status'] = 'been'): Visit => ({
    userId, placeId, score, status, visitCount: 1, firstVisitedOn: null, updatedAt: '2026-10-01',
  });
  const visits = [v('me', 'a', 9), v('me', 'b', 6), v('me', 'd', null, 'want'), v('mo', 'a', 8), v('mo', 'c', 10)];

  it('me: been and want-to-go', () => {
    const items = itemsForLens({ kind: 'me' }, { meId: 'me', places, visits });
    assert.deepEqual(items.map((i) => [i.place.id, i.role]).sort(), [['a', 'mine'], ['b', 'mine'], ['d', 'want']]);
  });
  it('person: shared is the hero, theirs is discovery, mine is context', () => {
    const items = itemsForLens({ kind: 'person', id: 'mo' }, { meId: 'me', places, visits });
    const roles = Object.fromEntries(items.map((i) => [i.place.id, i.role]));
    assert.deepEqual(roles, { a: 'both', c: 'theirs', b: 'context' });
    const a = items.find((i) => i.place.id === 'a')!;
    assert.equal(a.myScore, 9);
    assert.equal(a.theirScore, 8);
  });
  it('scoresFor ignores want-to-go', () => {
    assert.deepEqual([...scoresFor('me', visits).keys()].sort(), ['a', 'b']);
  });
});

describe('kinds', () => {
  it('a meat market is a butcher, not food', () => {
    assert.equal(kindFromName("Dave's Meat Market"), 'butcher');
    assert.equal(KINDS.butcher.category, 'shop');
    assert.equal(guessCategory('Ottomanelli Bros Meat Market'), 'shop');
  });
  it('specific beats generic', () => {
    assert.equal(kindFromName('Coffee Shop'), 'coffee');
    assert.equal(kindFromName('Smalls Jazz Club'), 'jazz');
    assert.equal(kindFromName("Leo's Deli & Grocery"), 'bodega');
    assert.equal(kindFromName('Green Kitchen'), 'restaurant');
    assert.equal(kindFromName('Lucali'), undefined);
  });
  it('can be held to a category', () => {
    assert.equal(kindFromName("The Butcher's Daughter", 'food'), undefined);
    assert.equal(kindFromName('Joe Coffee', 'food'), undefined);
  });
  it('falls back to the category icon when the kind does not fit', () => {
    const fallback = { food: 'f', coffee: 'c', bar: 'b', music: 'm', museum: 'mu', park: 'p', view: 'v', shop: 's', other: 'o' } as const;
    assert.equal(kindIcon('butcher', 'shop', fallback), 'food-steak');
    assert.equal(kindIcon('butcher', 'food', fallback), 'f');
    assert.equal(kindIcon('nonsense', 'bar', fallback), 'b');
  });
  it('ids fit the database check', () => {
    for (const k of KIND_IDS) assert.match(k, /^[a-z]{2,20}$/);
  });
});

describe('zoom to fit', () => {
  it('fits a neighborhood closer than a borough', () => {
    const ev = [
      { latitude: 40.7225, longitude: -73.99 },
      { latitude: 40.731, longitude: -73.976 },
    ];
    const bk = [
      { latitude: 40.58, longitude: -74.03 },
      { latitude: 40.73, longitude: -73.86 },
    ];
    const z = zoomToFit(ev, 390, 600);
    assert.ok(z > 14 && z < 16, String(z));
    assert.ok(zoomToFit(bk, 390, 600) < 11.5);
  });
});

describe('people search', () => {
  const people = [
    { id: 'me', handle: 'jess', name: 'Jess', color: 0 },
    { id: 'priya', handle: 'priyaeats', name: 'Priya', color: 1 },
    { id: 'mo', handle: 'mo.k', name: 'Mo', color: 2 },
    { id: 'zoe', handle: 'zo', name: 'Zoë Moreno', color: 3 },
  ];
  it('finds friends by name or handle, never yourself', () => {
    assert.deepEqual(searchPeople('pri', people, 'me').map((p) => p.id), ['priya']);
    assert.deepEqual(searchPeople('@priyaeats', people, 'me').map((p) => p.id), ['priya']);
    assert.deepEqual(searchPeople('jess', people, 'me'), []);
    assert.deepEqual(searchPeople('zoe', people, 'me').map((p) => p.id), ['zoe']);
  });
  it('first names first', () => {
    assert.deepEqual(searchPeople('mo', people, 'me').map((p) => p.id), ['mo', 'zoe']);
  });
});

describe('map title', () => {
  const alphabetCity = { latitude: 40.7255, longitude: -73.9787 };
  it('names the city when the whole city is in view, never a neighborhood', () => {
    assert.equal(scopeFor(10.4, { latitude: 40.7, longitude: -73.92 }).name, 'New York City'); // near Bushwick
    assert.equal(scopeFor(10.4, { latitude: 40.7, longitude: -73.92 }).has('anything'), true);
  });
  it('then the borough, the neighborhood, the micro-neighborhood', () => {
    assert.equal(scopeFor(12.2, alphabetCity).name, 'Manhattan');
    assert.equal(scopeFor(13.6, alphabetCity).name, 'East Village');
    assert.equal(scopeFor(15, alphabetCity).name, 'Alphabet City');
  });
  it('off the edge of the city, still New York City', () => {
    assert.equal(scopeFor(14, { latitude: 40.0, longitude: -75.0 }).name, 'New York City');
  });
});

describe('screen projection', () => {
  it('center lands mid-screen; one tile east at zoom 0 is 256 px over', () => {
    const cam = { center: { latitude: 40.72, longitude: -73.98 }, zoom: 14 };
    const size = { width: 400, height: 800 };
    const mid = toScreen(cam.center, cam, size);
    assert.ok(Math.abs(mid.x - 200) < 1e-6 && Math.abs(mid.y - 400) < 1e-6);
    const east = toScreen({ latitude: 0, longitude: 360 / 256 }, { center: { latitude: 0, longitude: 0 }, zoom: 8 }, size);
    assert.ok(Math.abs(east.x - (200 + 256)) < 1e-6);
    const north = toScreen({ latitude: 40.73, longitude: -73.98 }, cam, size);
    assert.ok(north.y < 400);
  });
});

describe('week labels', () => {
  const today = new Date(2026, 9, 8); // Oct 8
  it('never finer than a week', () => {
    assert.equal(weekLabel('2026-10-07', today), 'this week');
    assert.equal(weekLabel('2026-09-30', today), 'last week');
    assert.equal(weekLabel('2026-09-17', today), '3 weeks ago');
    assert.equal(weekLabel('2026-07-04', today), 'in July');
  });
});

describe('pin size by zoom', () => {
  it('full close in, two thirds over all of Manhattan, never gone', () => {
    assert.equal(pinScale(15), 1);
    assert.equal(pinScale(9.6), 0.68);
    assert.ok(pinScale(12.5) > 0.68 && pinScale(12.5) < 1);
    // Every pin that isn't context stays big enough for its icon (PlaceMarker MIN_ICON 15).
    assert.ok(Math.round(23 * pinScale(9.6)) >= 15);
    assert.ok(pinScale(13.5) < pinScale(14));
  });
});

describe('label declutter', () => {
  const at = (lng: number) => ({ latitude: 40.72, longitude: lng });
  it('the more important of two colliding labels wins', () => {
    const a = { id: 'a', coord: at(-73.95), size: 27, width: 110, priority: 50 };
    const b = { id: 'b', coord: at(-73.95002), size: 27, width: 110, priority: 90 };
    assert.deepEqual([...placeLabels([a, b], 16)], ['b']);
  });
  it('both show once zoomed in enough to make room', () => {
    const a = { id: 'a', coord: at(-73.95), size: 27, width: 110, priority: 50 };
    const b = { id: 'b', coord: at(-73.9484), size: 27, width: 110, priority: 90 };
    assert.equal(placeLabels([a, b], 14).size, 1);
    assert.equal(placeLabels([a, b], 17).size, 2);
  });
  it('a label never covers another pin', () => {
    // b sits right under a, where a's label would go.
    const a = { id: 'a', coord: { latitude: 40.72, longitude: -73.95 }, size: 27, width: 110, priority: 90 };
    const b = { id: 'b', coord: { latitude: 40.71992, longitude: -73.95 }, size: 27, width: 20, priority: 10 };
    assert.ok(!placeLabels([a, b], 17).has('a'));
  });
  it('estimates width from the name and score, capped', () => {
    assert.ok(labelWidth('Lilia', '10') < labelWidth('Maison Premiere', '9'));
    assert.equal(labelWidth('A very long restaurant name that goes on', '10'), 132);
  });
});

describe('agreement', () => {
  it('says the match in words', () => {
    assert.equal(agreement(null), null);
    assert.equal(agreement(90), 'agree on almost everything');
    assert.equal(agreement(73), 'mostly agree');
    assert.equal(agreement(40), 'rarely agree');
  });
});

describe('decimal scores', () => {
  it('rounds to a tenth and prints whole scores without one', () => {
    assert.equal(clampScore(8.74), 8.7);
    assert.equal(clampScore(12), 10);
    assert.equal(formatScore(9), '9');
    assert.equal(formatScore(8.7), '8.7');
    assert.equal(formatScore(9.96), '10');
  });
  it('a word for the whole number reached', () => {
    assert.equal(scoreWord(8.7), 'great');
    assert.equal(scoreWord(9), 'obsessed');
    assert.equal(scoreWord(9.9), 'obsessed');
  });
  it('blends color between whole stops, glyphs stay readable', () => {
    assert.equal(heat(8).fill, heat(8.0).fill);
    assert.notEqual(heat(8.5).fill, heat(8).fill);
    assert.notEqual(heat(8.5).fill, heat(9).fill);
    for (let s = 0; s <= 100; s++) {
      const h = heat(s / 10);
      assert.ok(contrast(h.fill, h.ink) >= 3, `score ${s / 10}: ${contrast(h.fill, h.ink)}`);
    }
  });
  it('score text stays readable on paper', () => {
    for (let s = 0; s <= 100; s++) {
      assert.ok(contrast(heatText(s / 10, '#F6F4F0', '#1C1A17'), '#F6F4F0') >= 2.5, `light ${s / 10}`);
      assert.ok(contrast(heatText(s / 10, '#121214', '#F2EFE9'), '#121214') >= 2.5, `dark ${s / 10}`);
    }
  });
});

describe('home', () => {
  const place = (id: string, hood: string, category: Place['category'] = 'food'): Place => ({
    id,
    name: id,
    category,
    coord: { latitude: 40.72, longitude: -73.95 },
    neighborhoodId: hood,
  });
  const places = new Map([place('lilia', 'wburg'), place('carota', 'wv'), place('dante', 'wv', 'bar'), place('veselka', 'ev')].map((p) => [p.id, p]));
  const v = (userId: string, placeId: string, score: number | null, on: string | null, status: Visit['status'] = 'been'): Visit => ({
    userId,
    placeId,
    status,
    score,
    visitCount: 1,
    firstVisitedOn: on,
    updatedAt: `${on ?? '2026-10-01'}T00:00:00Z`,
  });
  const people = [
    { id: 'me', handle: 'me', name: 'You', color: 0 },
    { id: 'priya', handle: 'p', name: 'Priya', color: 1 },
  ];
  const today = new Date(2026, 9, 9, 19); // Friday 7pm

  it('greets the moment', () => {
    assert.equal(greeting(today, 'Williamsburg'), 'Friday evening in Williamsburg.');
    assert.equal(greeting(new Date(2026, 9, 10, 1), null), 'Friday night.');
    assert.equal(tonightAsk(today, 'the West Village'), 'Friday night in the West Village: dinner, then a drink nearby, under $80 each');
    assert.equal(tonightAsk(new Date(2026, 9, 7, 19), null), 'Wednesday dinner near me, under $60 a person');
    assert.equal(tonightAsk(new Date(2026, 9, 11, 14), 'Greenpoint'), 'A slow Sunday afternoon in Greenpoint: a walk and somewhere to eat');
    assert.equal(tonightAsk(new Date(2026, 9, 7, 13), 'Greenpoint'), 'Wednesday lunch in Greenpoint, under $30 a person');
  });
  it('to try: newest first, nearest first once we know where you are, with the friend who loved it', () => {
    const near = new Map([...places].map(([id, pl]) => [id, id === 'dante' ? { ...pl, coord: { latitude: 40.7301, longitude: -74.0 } } : pl]));
    const visits = [
      { ...v('me', 'carota', null, null, 'want'), listedOn: '2026-10-01' },
      { ...v('me', 'dante', null, null, 'want'), listedOn: '2026-09-01' },
      v('me', 'lilia', 9, '2026-08-01'),
      v('priya', 'carota', 10, '2026-10-05'),
      v('me', 'veselka', null, null, 'want'),
    ];
    const list = toTry('me', visits, near, people, null);
    assert.deepEqual(list.map((t) => t.place.id), ['carota', 'dante', 'veselka']);
    assert.deepEqual(list[0].friend, { name: 'Priya', score: 10 });
    assert.equal(list[1].friend, null);
    const fromWestVillage = toTry('me', visits, near, people, { latitude: 40.7302, longitude: -74.0 });
    assert.equal(fromWestVillage[0].place.id, 'dante');
    assert.ok(fromWestVillage[0].away! < 50);
    assert.equal(toTry('me', visits, near, people, null, 1).length, 1);
  });
  it('friends at a place: best score first, only what they shared', () => {
    const mo = { id: 'mo', handle: 'mo', name: 'Mo', color: 2 };
    const visits = [v('me', 'lilia', 9, '2026-08-01'), v('priya', 'lilia', 8, '2026-10-06'), v('mo', 'lilia', 10, '2026-09-01'), v('mo', 'dante', 7, '2026-09-01')];
    const t = (id: string, userId: string, body: string, shared: boolean, on: string, photo?: string) => ({ id, userId, placeId: 'lilia', visitedOn: on, body, shared, photo });
    const thoughts = [
      t('a', 'mo', 'The agnolotti.', true, '2026-09-01'),
      t('b', 'mo', 'secret', false, '2026-09-02'),
      t('c', 'priya', '', true, '2026-10-06', 'p.jpg'),
      t('d', 'me', 'mine', true, '2026-08-01'),
    ];
    const takes = friendsAt('lilia', 'me', visits, thoughts, [...people, mo]);
    assert.deepEqual(takes.map((x) => [x.person.id, x.score]), [['mo', 10], ['priya', 8]]);
    assert.deepEqual(takes[0].notes.map((n) => n.body), ['The agnolotti.']);
    assert.equal(takes[1].notes[0].photo, 'p.jpg');
    assert.equal(friendsAt('carota', 'me', visits, thoughts, people).length, 0);
  });
  it('feed: friends recent scored visits, newest first, with what they shared and what it is to you', () => {
    const mo = { id: 'mo', handle: 'mo', name: 'Mo', color: 2 };
    const visits = [
      v('me', 'carota', null, null, 'want'),
      v('me', 'lilia', 9, '2026-08-01'),
      v('priya', 'carota', 10, '2026-10-05'),
      v('mo', 'lilia', 8, '2026-10-08'),
      v('mo', 'dante', 9, '2026-09-28'),
      v('priya', 'veselka', 9, '2026-06-01'),
      v('mo', 'veselka', null, '2026-10-07'),
    ];
    const thoughts = [{ id: 'n', userId: 'mo', placeId: 'lilia', visitedOn: '2026-10-08', body: ' Sat at the bar. ', shared: true }, { id: 'p', userId: 'mo', placeId: 'dante', visitedOn: '2026-09-28', body: 'private', shared: false }];
    const feed = friendsFeed('me', visits, thoughts, [...people, mo], places, today);
    assert.deepEqual(feed.map((f) => f.key), ['mo:lilia', 'priya:carota', 'mo:dante']);
    assert.deepEqual(feed[0].you, { kind: 'been', score: 9 });
    assert.equal(feed[0].note?.body, 'Sat at the bar.');
    assert.deepEqual(feed[1].you, { kind: 'list' });
    assert.deepEqual(feed[2].you, { kind: 'new' });
    assert.equal(feed[2].note, null);
    assert.equal(friendsFeed('me', visits, thoughts, [...people, mo], places, today, 8, 1).length, 1);
  });
  it('lists places waiting for a score', () => {
    const visits = [v('me', 'lilia', null, '2026-10-07'), v('me', 'veselka', 8, '2026-10-01'), v('me', 'dante', null, '2026-10-08')];
    assert.deepEqual(waitingForScore('me', visits, places).map((p) => p.id), ['dante', 'lilia']);
  });
  it('friends this week: your list first, then shared loves and their 9s', () => {
    const visits = [
      v('me', 'carota', null, null, 'want'),
      v('me', 'lilia', 9, '2026-08-01'),
      v('priya', 'carota', 10, '2026-10-05'),
      v('priya', 'lilia', 8, '2026-10-06'),
      v('priya', 'dante', 9, '2026-10-07'),
      v('priya', 'veselka', 9, '2026-09-01'),
    ];
    const news = friendsThisWeek('me', visits, people, places, today, 3);
    assert.deepEqual(news.map((n) => [n.place.id, n.reason]), [['carota', 'list'], ['lilia', 'both'], ['dante', 'top']]);
    assert.equal(friendsThisWeek('me', visits, people, places, today).length, 2);
  });
  it('remembers the note nearest a monthly anniversary', () => {
    const t = (id: string, on: string, body: string): Thought => ({ id, userId: 'me', placeId: 'lilia', visitedOn: on, body, shared: false });
    const r = rememberThis('me', [t('a', '2026-09-30', 'too recent'), t('b', '2026-09-08', 'a month ago'), t('c', '2026-08-20', 'in between')], today);
    assert.equal(r?.thought.id, 'b');
    assert.equal(r?.when, 'A month ago');
    assert.equal(rememberThis('me', [t('a', '2026-10-01', 'new')], today), null);
  });
  it('edges of your map: a friend’s 8+ first, then the nearest', () => {
    const hood = (id: string, lng: number): Neighborhood => ({ id, name: id, borough: 'Brooklyn', center: { latitude: 40.7, longitude: lng }, area: id });
    const hoods = [hood('known', -73.95), hood('near', -73.94), hood('nearer', -73.945), hood('far', -73.8)];
    const edges = edgesOfMap(new Set(['known']), hoods, [{ hoodId: 'near', friend: 'Mo', place: 'X', score: 9 }]);
    assert.deepEqual(edges.map((e) => e.hood.id), ['near', 'nearer']);
    assert.equal(edges[0].friend?.name, 'Mo');
    assert.equal(edges[1].next, 'known');
  });
});

describe('photos', () => {
  it('crops the largest centered 4:5', () => {
    assert.deepEqual(centerCrop(4000, 3000), { originX: 800, originY: 0, width: 2400, height: 3000 }); // landscape
    assert.deepEqual(centerCrop(3000, 4000), { originX: 0, originY: 125, width: 3000, height: 3750 }); // portrait
    assert.deepEqual(centerCrop(1000, 1000), { originX: 100, originY: 0, width: 800, height: 1000 }); // square
  });
  it('stores photos by relative path', () => {
    assert.ok(isStoredPhoto('photos/abc.jpg'));
    assert.ok(!isStoredPhoto('data:image/jpeg;base64,xyz'));
  });
});

describe('refer a friend', () => {
  it('reads like a text from you, with score, address and handle', () => {
    assert.equal(
      referText({ name: 'Lilia', hood: 'Williamsburg', score: 9.4, address: '567 Union Ave', handle: 'jesspark' }),
      ["You'd love Lilia in Williamsburg. I gave it a 9.4.", '567 Union Ave', '', 'From my map on Pinky (@jesspark)'].join('\n'),
    );
  });
  it('leaves out what it does not know', () => {
    assert.equal(referText({ name: 'Dante', score: null }), ["You'd love Dante.", '', 'From my map on Pinky'].join('\n'));
    assert.equal(
      referText({ name: 'Joe’s', hood: 'Williamsburg', score: 10, address: '  ' }),
      ["You'd love Joe’s in Williamsburg. I gave it a 10.", '', 'From my map on Pinky'].join('\n'),
    );
  });
  it('invite is one plain line, with your handle when you have one', () => {
    assert.equal(inviteText('jesspark'), "Join me on Pinky so we can compare places. I'm @jesspark.");
    assert.equal(inviteText(null), 'Join me on Pinky so we can compare places.');
  });
  it('asks a friend to go, and thanks the one who loved it', () => {
    assert.equal(goWithText({ name: 'Via Carota' }), "Want to try Via Carota this week? It's on both our lists.");
    assert.equal(thanksText({ name: 'Tatiana', score: 9.2 }), 'Finally went to Tatiana because of you. I gave it a 9.2.');
  });
  it('puts the invite link on its own line', () => {
    assert.equal(inviteText('jesspark', 'https://pinky.expo.app/i/?c=abc'), "Join me on Pinky so we can compare places. I'm @jesspark.\nhttps://pinky.expo.app/i/?c=abc");
    assert.equal(inviteText(null, null), 'Join me on Pinky so we can compare places.');
  });
});

describe('count', () => {
  it('says 1 place, not 1 places', () => {
    assert.equal(count(1, 'place'), '1 place');
    assert.equal(count(0, 'place'), '0 places');
    assert.equal(count(12, 'neighborhood'), '12 neighborhoods');
    assert.equal(count(1, 'friend'), '1 friend');
  });
});

describe('send the plan', () => {
  it('lists the stops in order with their times', () => {
    assert.equal(
      planText({ picks: [{ name: 'Lilia', slot: '7:30 · dinner', hood: 'Williamsburg' }, { name: 'Maison Premiere', slot: '9:30 · drinks', hood: 'Williamsburg' }], handle: 'jesspark' }),
      ['Here’s the plan:', '7:30 · dinner: Lilia, Williamsburg', '9:30 · drinks: Maison Premiere, Williamsburg', '', 'Planned on Pinky (@jesspark)'].join('\n'),
    );
  });
  it('reads as ideas when there is no order', () => {
    assert.equal(planText({ picks: [{ name: 'Lucali', hood: 'Carroll Gardens' }, { name: 'Dante' }] }), ['A few ideas:', 'Lucali, Carroll Gardens', 'Dante', '', 'Planned on Pinky'].join('\n'));
    assert.equal(planText({ picks: [{ name: 'Lucali', slot: ' ' }] }).split('\n')[0], 'Let’s go here:');
  });
});

describe('undo a removal', () => {
  const v = (userId: string, placeId: string, status: Visit['status'] = 'want'): Visit => ({ userId, placeId, status, score: null, visitCount: 0, firstVisitedOn: null, updatedAt: '2026-10-01' });
  const t = (id: string, userId: string, placeId: string): Thought => ({ id, userId, placeId, visitedOn: '2026-10-01', body: id, shared: false });
  const visits = [v('me', 'a'), v('mo', 'a', 'been'), v('me', 'b')];
  const thoughts = [t('t1', 'me', 'a'), t('t2', 'mo', 'a'), t('t3', 'me', 'b')];

  it('takes only your visit and notes for that place', () => {
    const r = takePlace('me', 'a', visits, thoughts);
    assert.deepEqual(r.visits.map((x) => `${x.userId}:${x.placeId}`), ['mo:a', 'me:b']);
    assert.deepEqual(r.thoughts.map((x) => x.id), ['t2', 't3']);
    assert.equal(r.taken.visit?.userId, 'me');
    assert.deepEqual(r.taken.thoughts.map((x) => x.id), ['t1']);
  });

  it('puts it all back', () => {
    const r = takePlace('me', 'a', visits, thoughts);
    const back = putBack('me', r.taken, r.visits, r.thoughts);
    assert.equal(back.visits.length, 3);
    assert.deepEqual(back.thoughts.map((x) => x.id).sort(), ['t1', 't2', 't3']);
  });

  it('keeps what you did since, and never doubles a note', () => {
    const r = takePlace('me', 'a', visits, thoughts);
    const again = [...r.visits, v('me', 'a', 'been')];
    const back = putBack('me', r.taken, again, [...r.thoughts, t('t1', 'me', 'a')]);
    assert.equal(back.visits.filter((x) => x.userId === 'me' && x.placeId === 'a')[0].status, 'been');
    assert.equal(back.thoughts.filter((x) => x.id === 't1').length, 1);
  });
});

describe("friends' picks", () => {
  const place = (id: string, lat: number): Place => ({ id, name: id, category: 'food', coord: { latitude: lat, longitude: -73.99 }, neighborhoodId: 'x' });
  const places = new Map([place('near', 40.7301), place('far', 40.76), place('been', 40.73), place('meh', 40.73), place('listed', 40.75)].map((p) => [p.id, p]));
  const v = (userId: string, placeId: string, score: number | null, status: Visit['status'] = 'been'): Visit => ({ userId, placeId, status, score, visitCount: 1, firstVisitedOn: null, updatedAt: '2026-10-01' });
  const visits = [
    v('mo', 'near', 8.5), v('priya', 'near', 9.4), v('mo', 'far', 10), v('mo', 'been', 9), v('me', 'been', 7),
    v('sam', 'meh', 7.9), v('priya', 'listed', 8), v('me', 'listed', null, 'want'), v('dani', 'far', 6),
  ];
  const here = { latitude: 40.73, longitude: -73.99 };

  it("is friends' 8s and up that you haven't been to, nearest first", () => {
    const picks = friendsPicks('me', visits, places, here);
    assert.deepEqual(picks.map((p) => p.place.id), ['near', 'listed', 'far']);
    assert.equal(PICK_SCORE, 8);
  });
  it('keeps the friends who loved it, best first, and the best score', () => {
    const near = friendsPicks('me', visits, places, here)[0];
    assert.deepEqual(near.lovers.map((l) => l.userId), ['priya', 'mo']);
    assert.equal(near.best, 9.4);
    assert.ok(near.distanceM < 50);
  });
  it('a place on your list is still a pick, marked as listed; a 6 never counts', () => {
    const picks = friendsPicks('me', visits, places, here);
    assert.equal(picks.find((p) => p.place.id === 'listed')?.listed, true);
    assert.deepEqual(picks.find((p) => p.place.id === 'far')?.lovers.map((l) => l.userId), ['mo']);
  });
  it('shows on the map as their places, with yours as quiet context', () => {
    const items = itemsForLens({ kind: 'picks' }, { meId: 'me', places, visits });
    assert.deepEqual(items.filter((i) => i.role === 'theirs').map((i) => i.place.id).sort(), ['far', 'listed', 'near']);
    assert.deepEqual(items.filter((i) => i.role === 'context').map((i) => i.place.id), ['been']);
  });
});

describe('share to Pinky', () => {
  it('knows where a link came from', () => {
    assert.equal(sourceOf('https://www.tiktok.com/@eats/video/123'), 'tiktok');
    assert.equal(sourceOf('https://vm.tiktok.com/ZM123/'), 'tiktok');
    assert.equal(sourceOf('https://www.instagram.com/p/Cx1/?igsh=abc'), 'instagram');
    assert.equal(sourceOf('https://maps.apple.com/?q=Lilia&ll=40.71,-73.95'), 'apple_maps');
    assert.equal(sourceOf('https://maps.app.goo.gl/AbC123'), 'google_maps');
    assert.equal(sourceOf('https://www.google.com/maps/place/Lilia/@40.71,-73.95,17z'), 'google_maps');
    assert.equal(sourceOf('https://www.eater.com/maps/best-nyc'), 'web');
    assert.equal(sourceOf(undefined), 'text');
  });
  it('reads the name and spot from maps links', () => {
    assert.deepEqual(fromMapsLink('https://maps.apple.com/?q=Lilia&ll=40.7175,-73.9524'), { name: 'Lilia', coord: { latitude: 40.7175, longitude: -73.9524 } });
    assert.deepEqual(fromMapsLink('https://maps.apple.com/place?address=567%20Union%20Ave&coordinate=40.7175,-73.9524&name=Lilia'), { name: 'Lilia', coord: { latitude: 40.7175, longitude: -73.9524 } });
    assert.deepEqual(fromMapsLink('https://www.google.com/maps/place/Via+Carota/@40.7333,-74.0036,17z/data=x'), { name: 'Via Carota', coord: { latitude: 40.7333, longitude: -74.0036 } });
  });
  it('finds the place in a caption', () => {
    assert.deepEqual(namesInCaption('best pasta of my life 😭\n📍 Lilia, Williamsburg #nyceats').names, ['Lilia']);
    assert.deepEqual(namesInCaption('Dinner at Via Carota was everything. Get the cacio e pepe').names, ['Via Carota']);
    assert.deepEqual(namesInCaption('📍: Thai Diner | 186 Mott St').names, ['Thai Diner']);
    assert.deepEqual(namesInCaption('omg @liliabrooklyn did it again').handles, ['liliabrooklyn']);
    assert.deepEqual(namesInCaption('The best bagel in New York is Russ & Daughters').names, ['Russ & Daughters']);
  });
  it('reads a whole share: link plus caption', () => {
    const s = parseShared('NYC’s best soup dumplings 📍 Nan Xiang Xiao Long Bao, Flushing https://www.tiktok.com/@a/video/1');
    assert.equal(s.source, 'tiktok');
    assert.equal(s.url, 'https://www.tiktok.com/@a/video/1');
    assert.deepEqual(s.names, ['Nan Xiang Xiao Long Bao']);
    const ig = parseShared('https://www.instagram.com/p/Cx1/');
    assert.equal(ig.source, 'instagram');
    assert.deepEqual(ig.names, []);
    assert.equal(ig.caption, undefined);
  });
  it('puts the exact name first', () => {
    const r = bestFirst([{ name: 'Lilia Beach' }, { name: 'Lilia Caffé' }, { name: 'Lilia' }, { name: 'Kit & Lili' }], 'lilia');
    assert.deepEqual(r.map((x) => x.name), ['Lilia', 'Lilia Beach', 'Lilia Caffé', 'Kit & Lili']);
  });
  it('notices the neighborhood a caption names', () => {
    const hoods = [{ name: 'Village' }, { name: 'East Village' }, { name: 'Williamsburg' }];
    assert.equal(hoodMentioned('best ramen in the east village!!', hoods)?.name, 'East Village');
    assert.equal(hoodMentioned('Lilia, Williamsburg', hoods)?.name, 'Williamsburg');
    assert.equal(hoodMentioned('nothing here', hoods), undefined);
  });
  it('keeps a private note of where you saw it', () => {
    const s = parseShared('📍 Lilia https://www.tiktok.com/@a/video/1');
    assert.equal(savedNote(s), 'Saved from TikTok. “📍 Lilia”\nhttps://www.tiktok.com/@a/video/1');
  });
});

describe('opening hours (OpenStreetMap)', () => {
  const at = (day: number, h: number, m = 0) => ({ day, minute: h * 60 + m });
  it('reads the usual week', () => {
    const w = parseHours('Mo-Sa 16:30-23:00; Su 11:00-15:00,16:30-22:00')!;
    assert.deepEqual(w[0], [[990, 1380]]);
    assert.deepEqual(w[6], [[660, 900], [990, 1320]]);
  });
  it('keeps going past midnight', () => {
    const w = parseHours('Mo-Su 18:00-04:00')!;
    assert.equal(hoursLine(w, at(4, 23, 30)), 'Open · until 4 AM');
    assert.equal(hoursLine(w, at(5, 2)), 'Open · until 4 AM'); // Friday's night, Saturday 2am
    assert.equal(hoursLine(w, at(5, 5)), 'Closed · opens 6 PM');
    assert.equal(openLate(w, 0), true);
  });
  it('tells day lists from new rules', () => {
    const joes = parseHours('Mo-Th, Su 10:00-04:00; Fr, Sa 10:00-05:00')!;
    assert.deepEqual(joes[6], [[600, 1680]]);
    assert.deepEqual(joes[4], [[600, 1740]]);
    const pedros = parseHours('Mo-We 12:00-22:00, Th-Sa 12:00-24:00, Su 12:00-22:00')!;
    assert.deepEqual(pedros[3], [[720, 1440]]);
    assert.deepEqual(pedros[6], [[720, 1320]]);
  });
  it('takes the first schedule and drops labels', () => {
    const lilia = parseHours('Mo-Fr 17:30-23:00; Sa-Su 17:00-23:00 "restaurant"||Mo-Su 07:00-16:00 "cafe"')!;
    assert.deepEqual(lilia[0], [[1050, 1380]]);
    assert.deepEqual(lilia[5], [[1020, 1380]]);
  });
  it('labels a list row only when it is open now', () => {
    assert.equal(openNowLabel('Mo-Su 18:00-04:00', at(5, 2)), 'open until 4 AM');
    assert.equal(openNowLabel('Mo-Su 18:00-04:00', at(5, 12)), null);
    assert.equal(openNowLabel('24/7', at(2, 3)), 'open 24 hours');
    assert.equal(openNowLabel(undefined, at(2, 3)), null);
    assert.equal(openNowLabel('sunrise-sunset', at(2, 12)), null);
  });
  it('says when it opens next', () => {
    const w = parseHours('Mo off; Tu-Su 17:00-22:00')!;
    assert.equal(hoursLine(w, at(0, 12)), 'Closed · opens tomorrow 5 PM');
    assert.equal(hoursLine(w, at(1, 12)), 'Closed · opens 5 PM');
    assert.equal(hoursLine(w, at(6, 23)), 'Closed · opens Tue 5 PM');
  });
  it('knows all day, and doesn’t guess at the unusual', () => {
    assert.equal(hoursLine(parseHours('24/7')!, at(2, 3)), 'Open 24 hours');
    assert.equal(hoursLine(parseHours('05:00-24:00')!, at(2, 23)), 'Open · until midnight');
    assert.equal(parseHours('Jan-Mar Mo-Fr 10:00-16:00'), null);
    assert.equal(parseHours('Mo-Fr sunrise-sunset'), null);
    assert.equal(parseHours(''), null);
    assert.ok(parseHours('Mo-Fr 09:00-17:00; PH off'));
  });
  it('says the time the way people do', () => {
    assert.equal(clock(23 * 60), '11 PM');
    assert.equal(clock(4 * 60 + 30 + 1440), '4:30 AM');
    assert.equal(clock(720), 'noon');
    assert.equal(hoursAt(parseHours('Mo-Su 11:00-22:00')!, at(0, 10)).open, false);
  });
  it('reads the time in the city, not on the phone', () => {
    // 2026-10-20 03:30 UTC is Monday 11:30 PM in New York.
    assert.deepEqual(whenIn(new Date('2026-10-20T03:30:00Z'), 'America/New_York'), { day: 0, minute: 23 * 60 + 30 });
  });
});

describe('a search that understands how you ask', () => {
  const hoods = [{ name: 'Village' }, { name: 'East Village' }, { name: 'Williamsburg' }, { name: 'Chelsea' }];
  const people = [{ name: 'Sam' }, { name: 'Priya' }];
  const read = (q: string) => parseQuery(q, { hoods, people });
  it('reads a whole thought', () => {
    const q = read('ramen east village sam open late');
    assert.equal(q.type?.label, 'Ramen');
    assert.equal(q.hood?.name, 'East Village');
    assert.equal(q.person?.name, 'Sam');
    assert.equal(q.when, 'late');
    assert.equal(q.text, '');
    assert.deepEqual(q.tags.map((t) => t.label), ['Open late', 'East Village', 'Sam', 'Ramen']);
  });
  it('leaves a name alone', () => {
    const q = read('lilia');
    assert.equal(q.tags.length, 0);
    assert.equal(q.text, 'lilia');
  });
  it('keeps the rest of a name next to a type', () => {
    const q = read("Joe's Pizza");
    assert.equal(q.type?.label, 'Pizza');
    assert.equal(q.text, "joe's");
  });
  it('reads "that ramen place in the East Village Sam liked"', () => {
    const q = read('that ramen place in the East Village Sam liked');
    assert.equal(q.type?.label, 'Ramen');
    assert.equal(q.hood?.name, 'East Village');
    assert.equal(q.person?.name, "Sam");
    assert.equal(q.text, '');
  });
  it('knows cuisines and the longest phrase', () => {
    assert.equal(read('natural wine williamsburg').type?.label, 'Wine');
    assert.equal(read('korean bbq').type?.label, 'Korean BBQ');
    assert.equal(read('italian in chelsea').type?.label, 'Italian');
    assert.equal(read("priya's thai").person?.name, 'Priya');
  });
  it('fits a type by the directory or the name, whole words only', () => {
    const ramen = read('ramen').type!;
    assert.equal(fitsType(ramen, { name: 'Ivan Ramen', category: 'food' }, 'Japanese'), true);
    assert.equal(fitsType(ramen, { name: 'Minca', category: 'food' }, 'Ramen'), true);
    assert.equal(fitsType(ramen, { name: 'Lilia', category: 'food' }, 'Italian'), false);
    const art = read('art').type!;
    assert.equal(fitsType(art, { name: 'Martini Bar', category: 'bar' }), false);
    const thai = read('thai').type!;
    assert.equal(fitsType(thai, { name: 'Thai Diner', category: 'food' }), true);
    assert.equal(fitsType(read('bars').type!, { name: 'Attaboy', category: 'bar' }), true);
  });
  it('forgives spelling, but not in a name you know', () => {
    const q = read('ramne in willamsburg');
    assert.equal(q.type?.label, 'Ramen');
    assert.equal(q.hood?.name, 'Williamsburg');
    assert.equal(q.text, '');
    assert.equal(read('itallian').type?.label, 'Italian');
    assert.equal(editDistance('ramne', 'ramen'), 1);
    const named = parseQuery("raman's", { hoods, people, known: ["Raman's Deli"] });
    assert.equal(named.type, undefined);
    assert.equal(named.text, "raman's");
    const typo = read('ramne east village');
    assert.equal(withoutTag('ramne east village', typo.tags.find((t) => t.kind === 'type')!), 'east village');
  });
  it('reads facts, whose places, near me and boroughs', () => {
    const boroughs = ['Brooklyn', 'Queens', 'Manhattan'];
    const a = parseQuery('outdoor pizza friends loved', { hoods, people, boroughs });
    assert.deepEqual(a.features, ['outdoor']);
    assert.equal(a.scope, 'friends');
    assert.equal(a.type?.label, 'Pizza');
    const b = parseQuery("bars i haven't been near me", { hoods, people, boroughs });
    assert.equal(b.scope, 'new');
    assert.equal(b.nearMe, true);
    assert.equal(b.type?.label, 'Bars');
    const c = parseQuery('tacos brooklyn', { hoods, people, boroughs });
    assert.equal(c.borough, 'Brooklyn');
    assert.equal(parseQuery('new york pizza', { hoods, people, boroughs }).scope, undefined);
    assert.equal(parseQuery('coffee on my list', { hoods, people, boroughs }).scope, 'list');
  });
  it('takes a tag back off', () => {
    const q = read('ramen east village open late');
    assert.equal(withoutTag('ramen east village open late', q.tags.find((t) => t.kind === 'when')!), 'ramen east village');
  });
  it('reads "cheap ramen east village open plate" (a typo and a price word)', () => {
    const q = read('cheap ramen east village open plate');
    assert.deepEqual(q.tags.map((t) => t.label), ['Open late', 'East Village', 'Ramen']);
    assert.equal(q.text, '');
    const raw = 'cheap ramen east village open plate';
    assert.equal(withoutTag(raw, q.tags.find((t) => t.kind === 'when')!), 'cheap ramen east village');
  });
  it('never "fixes" everyday words: a date is not open late', () => {
    const q = read('cozy wine bar for a date in the west village');
    assert.equal(q.when, undefined);
    assert.ok(!q.tags.some((t) => t.label === 'Open late'));
  });
  it('forgives one typo in longer words, once the search is clearly a thought', () => {
    assert.equal(read('raman in williamsburg').type?.label, 'Ramen');
    assert.equal(read('ramen williamsbrug').hood?.name, 'Williamsburg');
    assert.equal(read('itallian in chelsea').type?.label, 'Italian');
    assert.equal(read('open now').when, 'now');
    assert.equal(read('wings').type?.label, 'Wings');
    assert.equal(read('bat in chelsea').type, undefined);
  });
  it('never reads a name you know as a typo', () => {
    assert.equal(parseQuery('kings county imperial', { hoods, people, known: ['Kings County Imperial'] }).tags.length, 0);
    assert.equal(read('lilia').tags.length, 0);
  });
  it('sets price words aside instead of matching names', () => {
    assert.equal(read('cheap thai').text, '');
    assert.equal(read('pizza under 20').text, '');
    assert.equal(read('fancy dinner chelsea').hood?.name, 'Chelsea');
  });
});

describe("you're at", () => {
  const poi = (name: string, distanceM: number, category: Place['category'] = 'food') => ({ id: name, name, category, coord: { latitude: 0, longitude: 0 }, distanceM });
  it('names the place you are in', () => {
    assert.equal(placeYoureAt([poi('Lilia', 8), poi('Lilia Caffé', 25, 'coffee')], 10)?.name, 'Lilia');
  });
  it('prefers a place to go out over the shop next door', () => {
    assert.equal(placeYoureAt([poi('Duane Reade', 9, 'shop'), poi('Attaboy', 14, 'bar')], 10)?.name, 'Attaboy');
  });
  it('says nothing when it can’t tell', () => {
    assert.equal(placeYoureAt([poi('Lilia', 8)], 120), null);
    assert.equal(placeYoureAt([poi('Lilia', 80)], 10), null);
    assert.equal(placeYoureAt([], 5), null);
  });
});


describe('send a place to a friend', () => {
  const mo = { id: 'mo', handle: 'mo.k', name: 'Mo', color: 0 };
  const priya = { id: 'priya', handle: 'priyaeats', name: 'Priya', color: 2 };
  const send = (id: string, over: Partial<Send>): Send => ({ id, fromMe: false, other: priya, placeId: 'russ', message: null, status: 'open', score: null, week: '2026-10-12', ...over });

  it('sending the same place again only changes the note', () => {
    const one = addSend([], send('a', { fromMe: true, other: mo, placeId: 'lilia', message: 'Sit at the bar' }));
    const two = addSend(one, send('b', { fromMe: true, other: mo, placeId: 'lilia', message: 'Get the mafaldini' }));
    assert.equal(two.length, 1);
    assert.equal(two[0].id, 'a');
    assert.equal(two[0].message, 'Get the mafaldini');
    // Once it's done, sending it again is a new send.
    assert.equal(addSend([{ ...two[0], status: 'completed' }], send('c', { fromMe: true, other: mo, placeId: 'lilia' })).length, 2);
  });

  it('what waits on you, and only you answer', () => {
    const all = [send('a', {}), send('b', { fromMe: true, other: mo }), send('c', { status: 'declined' })];
    assert.deepEqual(sentToYou(all).map((x) => x.id), ['a']);
    assert.equal(answerSend(all, 'a', true)[0].status, 'accepted');
    assert.equal(answerSend(all, 'a', false)[0].status, 'declined');
    assert.equal(answerSend(all, 'b', true)[1].status, 'open', "not yours to answer");
  });

  it('scoring it completes it, unless the visit is Just me', () => {
    const all = [send('a', {}), send('b', { status: 'accepted' }), send('c', { fromMe: true, other: mo })];
    assert.deepEqual(completeSends(all, 'russ', false).map((x) => x.status), ['completed', 'completed', 'open']);
    assert.equal(completeSends(all, 'russ', true), all);
    assert.equal(completeSends(all, 'lilia', false), all);
  });

  it('they went: your sends a friend scored', () => {
    const all = [send('a', { fromMe: true, other: mo, status: 'completed', score: 9 }), send('b', { fromMe: true, status: 'completed', score: null }), send('c', { status: 'completed' })];
    assert.deepEqual(theyWent(all).map((x) => x.id), ['a']);
    assert.deepEqual(sentTo([...all, send('d', { fromMe: true, other: mo, status: 'declined' })], 'russ').map((x) => x.id), ['a', 'b']);
  });

  it('names and notes', () => {
    assert.equal(names(['Mo']), 'Mo');
    assert.equal(names(['Mo', 'Dani']), 'Mo and Dani');
    assert.equal(names(['Mo', 'Dani', 'Sam']), 'Mo, Dani and Sam');
    assert.equal(cleanNote('   '), null);
    assert.equal(cleanNote('x'.repeat(200))?.length, 140);
  });
});

describe('who knows it best', () => {
  const v = (userId: string, placeId: string, score: number | null, extra: Partial<Visit> = {}): Visit => ({
    userId, placeId, status: 'been', score, visitCount: 1, firstVisitedOn: null, updatedAt: '', ...extra,
  });
  const flushing = new Set(['a', 'b', 'c', 'd']);
  const fits = (id: string) => flushing.has(id);
  it('picks the friend with the most loved places that fit', () => {
    const visits = [
      v('sam', 'a', 9), v('sam', 'b', 8.5), v('sam', 'c', 6),
      v('mo', 'a', 7), v('mo', 'b', 7), v('mo', 'c', 7), v('mo', 'd', 8),
      v('me', 'a', 10), v('me', 'b', 10), v('me', 'c', 10),
    ];
    assert.deepEqual(whoKnows(visits, 'me', fits), { personId: 'sam', count: 3, loved: 2 });
  });
  it('needs a few places, skips lists and Just me', () => {
    const visits = [v('sam', 'a', 9), v('sam', 'b', 9), v('sam', 'c', 9, { onlyMe: true }), v('sam', 'd', null, { status: 'want' })];
    assert.equal(whoKnows(visits, 'me', fits), null);
  });
  it('says it plainly', () => {
    assert.equal(expertLine({ personId: 's', count: 8, loved: 6 }, 'places here'), '8 places here, 6 of them 8+');
    assert.equal(expertLine({ personId: 's', count: 3, loved: 3 }, 'ramen places'), '3 ramen places, all 8+');
    assert.equal(expertLine({ personId: 's', count: 4, loved: 0 }, 'places here'), '4 places here');
  });
});

describe('your lists', () => {
  const list: PlaceList = { id: 'l1', title: 'Coffee to work from', slug: 'a1b2c3d4e5f6', placeIds: ['sey', 'abraco'], createdAt: '' };
  it('keeps titles tidy', () => {
    assert.equal(cleanTitle('  Date   spots \n'), 'Date spots');
    assert.equal(cleanTitle('x'.repeat(80)).length, 60);
    assert.equal(cleanTitle('   '), '');
  });
  it('adds at the end and takes out again', () => {
    assert.deepEqual(toggled(list, 'devocion').placeIds, ['sey', 'abraco', 'devocion']);
    assert.deepEqual(toggled(list, 'sey').placeIds, ['abraco']);
    assert.deepEqual(listsWith([list], 'abraco').map((l) => l.id), ['l1']);
  });
  it('shares a plain link', () => {
    assert.equal(listShareText(list), 'Coffee to work from, my list on Pinky: https://pinky.expo.app/l/?s=a1b2c3d4e5f6');
    assert.equal(slugFrom(new Uint8Array([0, 15, 16, 255, 1, 2, 9])), '000f10ff0102');
  });
});

describe('places from your photos', () => {
  const NY = 'America/New_York';
  const at = (iso: string) => new Date(iso).getTime();
  const lilia = { latitude: 40.7175, longitude: -73.9524 };
  const near = (c: { latitude: number; longitude: number }, m: number) => ({ latitude: c.latitude + m / 111_000, longitude: c.longitude });
  it('groups a day at one spot into one moment', () => {
    const ms = toMoments(
      [
        { id: 'a', at: at('2026-10-18T23:10:00Z'), coord: lilia },
        { id: 'b', at: at('2026-10-18T23:40:00Z'), coord: near(lilia, 20) },
        { id: 'c', at: at('2026-10-19T15:00:00Z'), coord: lilia },
        { id: 'd', at: at('2026-10-18T22:00:00Z'), coord: near(lilia, 400) },
      ],
      NY,
    );
    assert.equal(ms.length, 3);
    assert.deepEqual(ms.find((m) => m.day === '2026-10-18' && m.shots.length === 2)?.shots, ['b', 'a']);
  });
  it('leaves out home and work', () => {
    const home = { latitude: 40.76, longitude: -73.92 };
    const days = ['10-12', '10-13', '10-14', '10-15'].map((d, i) => ({ id: `h${i}`, at: at(`2026-${d}T14:00:00Z`), coord: home }));
    const ms = withoutRoutine(toMoments([...days, { id: 'l', at: at('2026-10-18T23:00:00Z'), coord: lilia }], NY));
    assert.deepEqual(ms.map((m) => m.shots), [['l']]);
  });
  it('only suggests a close outing place', () => {
    const pois = [
      { name: 'Laundromat', category: 'shop' as const, distanceM: 5 },
      { name: 'Lilia', category: 'food' as const, distanceM: 18 },
      { name: 'Far bar', category: 'bar' as const, distanceM: 80 },
    ];
    assert.equal(pickPlace(pois)?.name, 'Lilia');
    assert.equal(pickPlace(pois.filter((p) => p.name !== 'Lilia')), null);
  });
  it('says the day plainly', () => {
    assert.equal(momentDay('2026-10-18', '2026-10-21'), 'Sunday');
    assert.equal(momentDay('2026-10-20', '2026-10-21'), 'yesterday');
    assert.equal(momentDay('2026-10-04', '2026-10-21'), 'Oct 4');
  });
});

describe('plan with friends', () => {
  const v = (userId: string, placeId: string, status: 'been' | 'want', score: number | null = null, extra: Partial<Visit> = {}): Visit => ({
    userId, placeId, status, score, visitCount: status === 'been' ? 1 : 0, firstVisitedOn: null, updatedAt: '', ...extra,
  });
  const names: Record<string, string> = { mo: 'Mo', priya: 'Priya' };
  const nameOf = (id: string) => names[id] ?? '?';
  it('puts shared list places first, then one person’s love', () => {
    const visits = [
      v('me', 'lilia', 'want'), v('mo', 'lilia', 'want'),
      v('priya', 'dhamaka', 'been', 9), v('mo', 'dhamaka', 'want'),
      v('me', 'joes', 'been', 8.5),
      v('me', 'katz', 'been', 9), v('mo', 'katz', 'been', 9), v('priya', 'katz', 'been', 8),
      v('mo', 'meh', 'been', 6),
    ];
    const c = planCandidates(['me', 'mo', 'priya'], 'me', visits, nameOf);
    assert.deepEqual(c.map((x) => x.placeId), ['lilia', 'dhamaka', 'joes']);
    assert.equal(c[0].why, 'On your list and Mo’s');
    assert.equal(c[1].why, 'Priya’s 9 · new to you and Mo');
    assert.equal(c[2].why, 'Your 8.5 · new to Mo and Priya');
  });
  it('never offers your Just me places', () => {
    const visits = [v('me', 'secret', 'been', 9, { onlyMe: true })];
    assert.deepEqual(planCandidates(['me', 'mo'], 'me', visits, nameOf), []);
  });
  it('words', () => {
    assert.equal(namesList(['you', 'Mo', 'Priya']), 'you, Mo and Priya');
    assert.equal(planShareText('Out with Mo', 'aaaaaaaaaaaa'), 'Out with Mo: pick where we go on Pinky https://pinky.expo.app/p/?s=aaaaaaaaaaaa');
  });
});

describe('your month', () => {
  const pl = (id: string, hood: string): Place => ({ id, name: id, category: 'food', coord: { latitude: 0, longitude: 0 }, neighborhoodId: hood });
  const places = new Map([pl('a', 'ev'), pl('b', 'gp'), pl('c', 'ev'), pl('d', 'wb'), pl('s', 'ev')].map((p) => [p.id, p]));
  const v = (placeId: string, first: string | null, score: number | null, extra: Partial<Visit> = {}): Visit => ({
    userId: 'me', placeId, status: score === null && !first ? 'want' : 'been', score, visitCount: 1, firstVisitedOn: first, updatedAt: '', ...extra,
  });
  const visits = [
    v('a', '2026-09-02', 8),
    v('b', '2026-10-03', 9),
    v('c', '2026-10-12', 10, { checkedOffOn: '2026-10-12' }),
    v('d', '2026-10-20', 9.5, { onlyMe: true }),
  ];
  const thoughts: Thought[] = [
    { id: 't1', userId: 'me', placeId: 'a', visitedOn: '2026-10-05', body: 'again', shared: false },
    { id: 't2', userId: 'me', placeId: 'a', visitedOn: '2026-10-19', body: 'again', shared: false },
    { id: 't3', userId: 'me', placeId: 'c', visitedOn: '2026-10-12', body: 'wow', shared: false },
  ];
  const names: Record<string, string> = { ev: 'East Village', gp: 'Greenpoint', wb: 'Williamsburg' };
  it('counts the month, leaving out Just me', () => {
    const r = monthRecap('me', visits, thoughts, places, '2026-10', (id) => names[id]);
    assert.equal(r.newPlaces, 2);
    assert.deepEqual(r.newHoods, ['Greenpoint']);
    assert.equal(r.best?.place.id, 'c');
    assert.equal(r.checkedOff, 1);
    assert.equal(r.notes, 3);
    assert.deepEqual([r.back?.place.id, r.back?.times], ['a', 2]);
  });
  it('shows last month in the first week', () => {
    assert.equal(lastMonth('2026-01-03'), '2025-12');
    const r = monthRecap('me', visits, thoughts, places, '2026-10', (id) => names[id]);
    assert.equal(showRecapCard('2026-11-02', r), true);
    assert.equal(showRecapCard('2026-11-12', r), false);
  });
});

describe('what Pinky learns from everyone', () => {
  const v = (userId: string, placeId: string, extra: Partial<Visit> = {}): Visit => ({
    userId, placeId, status: 'been', score: 9, visitCount: 1, firstVisitedOn: '2026-10-15', updatedAt: '', ...extra,
  });
  it('needs three people for anything to show', () => {
    const two = [v('a', 'p', { priceLevel: 2, goodFor: ['dates'] }), v('b', 'p', { priceLevel: 2, goodFor: ['dates'] })];
    const i2 = mockInsights('p', two, [], '2026-10-22');
    assert.equal(i2.priceLevel, null);
    assert.deepEqual(i2.goodFor, []);
    assert.equal(insightLine(i2), null);
    const three = [...two, v('c', 'p', { priceLevel: 3, goodFor: ['dates', 'groups'] })];
    const i3 = mockInsights('p', three, [], '2026-10-22');
    assert.equal(i3.priceLevel, 2);
    assert.deepEqual(i3.goodFor, ['dates']);
    assert.equal(insightLine(i3), 'About $$ · good for dates · 3 people on Pinky');
  });
  it('leaves out Just me', () => {
    const vs = [v('a', 'p', { priceLevel: 2 }), v('b', 'p', { priceLevel: 2 }), v('c', 'p', { priceLevel: 2, onlyMe: true })];
    assert.equal(mockInsights('p', vs, [], '2026-10-22').priceLevel, null);
  });
  it('finds what is trending', () => {
    const places = new Map([['p', { id: 'p', name: 'P', category: 'food' as const, coord: { latitude: 0, longitude: 0 }, neighborhoodId: 'x' }]]);
    const vs = [v('a', 'p'), v('b', 'p', { status: 'want', listedOn: '2026-10-20', firstVisitedOn: null }), v('c', 'p')];
    assert.deepEqual(mockTrending(vs, places, '2026-10-22').map((t) => [t.place.id, t.people]), [['p', 3]]);
    assert.deepEqual(mockTrending(vs, places, '2026-11-30'), []);
  });
});

describe('find friends from contacts', () => {
  it('writes emails and phones the way the server does', () => {
    assert.equal(normalizeEmail('  Jess@Example.COM '), 'jess@example.com');
    assert.equal(normalizeEmail('not an email'), null);
    assert.equal(normalizePhone('(212) 228-9682'), '+12122289682');
    assert.equal(normalizePhone('+1 212 228 9682'), '+12122289682');
    assert.equal(normalizePhone('020 7946 0018', 'GB'), '+442079460018');
    assert.equal(normalizePhone('12'), null);
  });
  it('hashes to the same value as the database', () => {
    // private.contact_hash('+12122289682') and ('jess@example.com') on the live database.
    const h = (k: string) => createHash('sha256').update(HASH_PREFIX + k).digest('hex');
    assert.equal(h('+12122289682'), '2692b0fd8e551a12b9ba9e25ed72e09643ea7db502fe17eb57ceef9c449ead33');
    assert.equal(h('jess@example.com'), 'f9813466d0131e252ff54ba953600977f89837b05abbae340bb819b573ca8c02');
  });
  it('collects each key once and splits big address books', () => {
    const keys = contactKeys([
      { emails: ['Jess@example.com', 'jess@example.com '], phones: ['212-228-9682', undefined] },
      { phones: ['+1 (212) 228-9682', 'nope'] },
      { phones: [{ number: '020 7946 0018', country: 'gb' }, { number: undefined }] },
    ]);
    assert.deepEqual(keys.sort(), ['+12122289682', '+442079460018', 'jess@example.com']);
    assert.deepEqual(batches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  });
});

describe('the same place under two spellings', () => {
  const at = { latitude: 40.7265, longitude: -73.9786 };
  const near = { latitude: 40.7267, longitude: -73.9787 };
  const far = { latitude: 40.74, longitude: -73.99 };
  it('matches apostrophes, "the", & and a longer name', () => {
    assert.ok(samePlace({ name: "Pop's Pizza", coord: at }, { name: 'Pop’s Pizza', coord: near }));
    assert.ok(samePlace({ name: 'Pops Pizza', coord: at }, { name: "Pop's Pizza", coord: near }));
    assert.ok(samePlace({ name: 'The Met', coord: at }, { name: 'Met', coord: near }));
    assert.ok(samePlace({ name: 'The Strand', coord: at }, { name: 'Strand', coord: near }));
    assert.ok(samePlace({ name: 'Fanelli', coord: at }, { name: 'Fanelli Cafe', coord: near }));
    assert.ok(samePlace({ name: 'Barnes & Noble', coord: at }, { name: 'Barnes and Noble', coord: near }));
  });
  it('keeps different places apart', () => {
    assert.equal(samePlace({ name: "Pop's Pizza", coord: at }, { name: "Pop's Pizza", coord: far }), false);
    assert.equal(samePlace({ name: 'Joe', coord: at }, { name: "Joe's Pizza", coord: near }), false);
    assert.equal(samePlace({ name: 'Mokyo', coord: at }, { name: 'Sunny & Annie', coord: near }), false);
  });
});

describe('the title names what is on screen', () => {
  it('says Manhattan when all of Manhattan fits', () => {
    const t = scopeForView({ latitude: 40.7831, longitude: -73.9712 }, 10_000, 25_000);
    assert.equal(t.kind, 'borough');
    assert.equal(t.name, 'Manhattan');
  });
  it('says Brooklyn for all of Brooklyn, New York City for all five boroughs', () => {
    assert.equal(scopeForView({ latitude: 40.65, longitude: -73.95 }, 16_000, 30_000).name, 'Brooklyn');
    assert.equal(scopeForView({ latitude: 40.7, longitude: -73.93 }, 45_000, 95_000).kind, 'city');
  });
  it('names the neighborhood up close', () => {
    const t = scopeForView({ latitude: 40.7265, longitude: -73.9815 }, 400, 800);
    assert.equal(t.kind, 'hood');
    assert.equal(t.name, neighborhoodAt({ latitude: 40.7265, longitude: -73.9815 })?.name);
  });
  it('says Manhattan when all of it is on screen, even centered over the river', () => {
    // The demo's view: Manhattan whole, with Brooklyn, Queens and the Bronx around it.
    assert.equal(scopeForView({ latitude: 40.745, longitude: -73.955 }, 18_000, 29_000).name, 'Manhattan');
  });
  it('says Queens or the Bronx when most of what you see is there', () => {
    assert.equal(scopeForView({ latitude: 40.72, longitude: -73.82 }, 18_000, 30_000).name, 'Queens');
    assert.equal(scopeForView({ latitude: 40.845, longitude: -73.87 }, 12_000, 20_000).name, 'Bronx');
  });
  it('over the river, names the land you can see', () => {
    // The middle of the East River off Midtown, Manhattan and Queens on either side.
    const t = scopeForView({ latitude: 40.752, longitude: -73.962 }, 2_000, 4_000);
    assert.notEqual(t.kind, 'city');
  });
});

describe('inNyc', () => {
  it('keeps the five boroughs and their piers, drops New Jersey and Long Island', () => {
    const inside: [string, number, number][] = [
      ['Katz’s', 40.7223, -73.9874],
      ['Chelsea Piers', 40.7466, -74.0083],
      ['Pier 17', 40.7058, -74.0019],
      ['Rockaway Beach 90th St', 40.5851, -73.8159],
      ['St. George, Staten Island', 40.6437, -74.0736],
      ['Arthur Ave, Bronx', 40.8554, -73.8881],
    ];
    const outside: [string, number, number][] = [
      ['Newark Penn Station', 40.7347, -74.1644],
      ['Jersey City, Exchange Place', 40.7163, -74.0329],
      ['Hoboken, Washington St', 40.7440, -74.0290],
      ['Yonkers', 40.9312, -73.8988],
      ['Great Neck', 40.8007, -73.7285],
    ];
    for (const [name, latitude, longitude] of inside) assert.ok(inNyc({ latitude, longitude }), name);
    for (const [name, latitude, longitude] of outside) assert.ok(!inNyc({ latitude, longitude }), name);
  });
});

describe('streetAddress', () => {
  it('keeps the street part, the way Apple Maps shows it', () => {
    const cases: [string | null, string | undefined][] = [
      ['65th Pl, New York, 11378', '65th Pl'],
      ['1411 Broadway, New York, NY 10001', '1411 Broadway'],
      ['262 W 38th St, New York, NY 10018, United States', '262 W 38th St'],
      ['36 West 47th Street Suite 607 New York, NY 10036', '36 W 47th St'],
      ['139 Center St Ste 304 New York NY 10013-4554 New york NY 10013 United States', '139 Center St'],
      ['918 E. 51st Street, Brooklyn, NY 11203', '918 E 51st St'],
      ['Avenue, 139 Flatbush Ave, Brooklyn, NY 11217', '139 Flatbush Ave'],
      ['Union Ave &, N 12th St', 'Union Ave & N 12th St'],
      ['976 Grand Street, Studio D', '976 Grand St'],
      ['23 Vanderbilt Avenue, Grand Central Terminal  Dining Concourse/ Track 115', '23 Vanderbilt Ave'],
      ['300 Cadman Plaza West One Pierrepont Plaza 12th Floor #162', '300 Cadman Plaza West One Pierrepont Plaza'],
      ['3005 Whitestone Expressway (in Whitestone Lanes parking lot)', '3005 Whitestone Expy'],
      ['70-64 Kissena Blvd, Flushing, NY 11367', '70-64 Kissena Blvd'],
      ['Terminal 4, Concourse B', 'Terminal 4'],
      ['1 Box St', '1 Box St'],
      ['575 Flatbush Ave', '575 Flatbush Ave'],
      ['18 Grattan St', '18 Grattan St'],
      ['514 Central Ave Jersey City, NJ 07307', '514 Central Ave'],
      ['West End Ave', 'West End Ave'],
      [null, undefined],
      ['', undefined],
    ];
    for (const [raw, want] of cases) assert.equal(streetAddress(raw), want, String(raw));
  });
});

describe('To try page', () => {
  const pl = (id: string) => ({ id, name: id, category: 'food', coord: { latitude: 0, longitude: 0 }, neighborhoodId: 'x' }) as unknown as TryItem['place'];
  const a: TryItem = { place: pl('a'), listedOn: '2026-11-01', away: 900, friend: { name: 'Priya', score: 8.5 } };
  const b: TryItem = { place: pl('b'), listedOn: '2026-12-01', away: 300, friend: null };
  const c: TryItem = { place: pl('c'), listedOn: '2026-10-01', away: 100, friend: { name: 'Mo', score: 9.6 } };
  const ids = (xs: TryItem[]) => xs.map((x) => x.place.id).join('');
  it('nearest, newest and friends picks', () => {
    assert.equal(ids(sortToTry([a, b, c], 'near')), 'cba');
    assert.equal(ids(sortToTry([a, b, c], 'new')), 'bac');
    assert.equal(ids(sortToTry([a, b, c], 'friends')), 'cab');
  });
  it('nearest without a location falls back to newest', () => {
    assert.equal(ids(sortToTry([a, { ...b, away: null }, c], 'near')), 'bac');
  });
});
