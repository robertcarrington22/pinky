import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isWantList, missingRanks, parseFrame, readScore, stitch, sureness, whereIs, type Frame, type Line } from './beli.ts';
import { CITY } from './city.ts';

// Lines placed where Apple's text recognition finds them on Robert's Been list (Dec 2, 2026
// screenshot, 1185 x 2576), as screen fractions.
const L = (text: string, x: number, y: number, confidence = 0.95, w = 0.5, h = 0.02): Line => ({ text, confidence, x, y, w, h });
const chrome = [L('10:15', 0.11, 0.03), L('MY LISTS', 0.42, 0.1), L('All', 0.04, 0.15), L('Been', 0.04, 0.185), L('Want to Try', 0.18, 0.185), L('City', 0.17, 0.235), L('Score', 0.09, 0.28)];
const row = (y: number, rank: number, name: string, score: string, price: string, area: string, conf = 0.95): Line[] => [
  L(`${rank}. ${name}`, 0.04, y, conf),
  L(score, 0.86, y + 0.008, 0.9, 0.08, 0.018),
  L(price, 0.04, y + 0.024),
  L(`Y1 • ${area}`, 0.04, y + 0.042, 0.8),
  L('1880 mi • Open • Closes 9:00 PM', 0.04, y + 0.098, 0.9),
];

const frame1: Frame = {
  t: 0,
  lines: [
    ...chrome,
    ...row(0.318, 1, 'King Sushi', '10.0', '$$$ • Sushi', 'Jackson, WY'),
    ...row(0.47, 2, 'Kampai', '9.8', '$$$$ • Sushi, Omakase', 'Jackson, WY'),
    ...row(0.623, 3, 'Glorietta Trattoria', '9.6', '$$$ • Italian', 'Jackson, WY'),
    ...row(0.776, 4, 'Mokyo', '9.3', '$$$ • Asian Fusion, Korean, Tapas', 'East Village, Manhattan'),
    L('View Map', 0.71, 0.833, 0.99, 0.25, 0.03),
    L('Feed', 0.07, 0.95),
    L('Your Lists', 0.24, 0.95),
  ],
};
// Scrolled on: rows 3 to 6, with row 6 misread once and row 5 cut off at the bottom of frame 3.
const frame2: Frame = {
  t: 0.33,
  lines: [
    ...chrome,
    ...row(0.318, 3, 'Glorietta Trattoria', '9.6', '$$$ • Italian', 'Jackson, WY'),
    ...row(0.47, 4, 'Mokyo', '9.3', '$$$ • Asian Fusion, Korean, Tapas', 'East Village, Manhattan'),
    ...row(0.623, 5, 'Via Carota', '9.1', '$$$ • Italian', 'West Village, Manhattan'),
    ...row(0.776, 6, 'Lila', '8.9', '$$$ • Italian', 'Williamsburg, Brooklyn', 0.4),
  ],
};
const frame3: Frame = {
  t: 0.66,
  lines: [...chrome, ...row(0.318, 5, 'Via Carota', '9.1', '$$$ • Italian', 'West Village, Manhattan'), ...row(0.47, 6, 'Lilia', '8.9', '$$$ • Italian', 'Williamsburg, Brooklyn'), ...row(0.623, 6, 'Lilia', '8.9', '$$$ • Italian', 'Williamsburg, Brooklyn')],
};

describe('Import from Beli', () => {
  it('reads Beli scores and nothing else', () => {
    assert.equal(readScore('10.0'), 10);
    assert.equal(readScore('9.8'), 9.8);
    assert.equal(readScore('9,8'), 9.8);
    assert.equal(readScore('40'), null);
    assert.equal(readScore('10:15'), null);
    assert.equal(readScore('11.0'), null);
  });

  it('reads every row of one frame: rank, name, score, price, cuisine and neighborhood', () => {
    const rows = parseFrame(frame1.lines);
    assert.deepEqual(
      rows.map((r) => [r.rank, r.name, r.score, r.price, r.cuisine, r.area]),
      [
        [1, 'King Sushi', 10, 3, 'Sushi', 'Jackson, WY'],
        [2, 'Kampai', 9.8, 4, 'Sushi, Omakase', 'Jackson, WY'],
        [3, 'Glorietta Trattoria', 9.6, 3, 'Italian', 'Jackson, WY'],
        [4, 'Mokyo', 9.3, 3, 'Asian Fusion, Korean, Tapas', 'East Village, Manhattan'],
      ],
    );
  });

  it('joins a rank Apple read apart from its name, and keeps names that start like a distance', () => {
    const lines = [L('7.', 0.04, 0.3, 0.9, 0.04), L('Mi Casa', 0.1, 0.3), L('8.7', 0.86, 0.308), L('$$ • Mexican', 0.04, 0.324), L('Y1 • Bushwick, Brooklyn', 0.04, 0.342)];
    const [r] = parseFrame(lines);
    assert.deepEqual([r.rank, r.name, r.score, r.area], [7, 'Mi Casa', 8.7, 'Bushwick, Brooklyn']);
    // A distance line is never a row.
    assert.equal(parseFrame([L('0.3 mi • Closed • Opens 6:00 PM Thu', 0.04, 0.5)]).length, 0);
  });

  it('a row without a price still finds its cuisine and neighborhood', () => {
    const [r] = parseFrame([L('9. Mamoun’s', 0.04, 0.3), L('7.4', 0.86, 0.308), L('Middle Eastern', 0.04, 0.324), L('• Greenwich Village, Manhattan', 0.04, 0.342)]);
    assert.deepEqual([r.price, r.cuisine, r.area], [null, 'Middle Eastern', 'Greenwich Village, Manhattan']);
  });

  it('votes every frame into one list in Beli order, so one bad read loses', () => {
    const rows = stitch([frame1, frame2, frame3]);
    assert.deepEqual(
      rows.map((r) => [r.rank, r.name, r.score]),
      [
        [1, 'King Sushi', 10],
        [2, 'Kampai', 9.8],
        [3, 'Glorietta Trattoria', 9.6],
        [4, 'Mokyo', 9.3],
        [5, 'Via Carota', 9.1],
        [6, 'Lilia', 8.9],
      ],
    );
    assert.equal(rows.find((r) => r.rank === 4)!.seen, 2);
    assert.deepEqual(missingRanks(rows), []);
    assert.deepEqual(missingRanks(rows.filter((r) => r.rank !== 3 && r.rank !== 4)), [[3, 4]]);
    assert.equal(isWantList(rows), false);
  });

  it("knows a cut-off name, and a Want to Try list (no scores)", () => {
    const rows = stitch([{ t: 0, lines: [L('1. Le Coucou Restaur…', 0.04, 0.3), L('$$$$ • French', 0.04, 0.324), L('2. Dhamaka', 0.04, 0.45), L('$$ • Indian', 0.04, 0.474)] }]);
    assert.equal(rows[0].name, 'Le Coucou Restaur');
    assert.equal(rows[0].truncated, true);
    assert.equal(isWantList(rows), true);
  });

  it('looks for a place in its neighborhood, its borough or the city, and knows when it is not in New York', () => {
    const ev = whereIs('East Village, Manhattan', CITY.center);
    assert.ok(ev.inCity && ev.radiusM === 2500 && Math.abs(ev.center.latitude - 40.727) < 0.01);
    const bk = whereIs('Somewhere Odd, Brooklyn', CITY.center);
    assert.ok(bk.inCity && bk.radiusM > 2500);
    const ny = whereIs('New York, NY', CITY.center);
    assert.ok(ny.inCity && ny.radiusM === 30000);
    assert.equal(whereIs('Jackson, WY', CITY.center).inCity, false);
    assert.equal(whereIs('Paris, France', CITY.center).inCity, false);
  });

  it('is sure of the same name at a place to eat, and asks about the rest', () => {
    assert.equal(sureness('Mokyo', { name: 'Mokyo', category: 'food', similarity: 1, distanceM: 200 }), 'sure');
    assert.equal(sureness('Dante', { name: 'Dante NYC', category: 'food', similarity: 0.6, distanceM: 550 }), 'sure');
    assert.equal(sureness('Kampai Sushi', { name: 'Kampai Sushi Bar', category: 'food', similarity: 0.7, distanceM: 300 }), 'sure');
    // One word the directory carries on with: could be a misread name ("Lila" for "Lilia").
    assert.equal(sureness('Lila', { name: 'Lila Gans', category: 'food', similarity: 0.5, distanceM: 290 }), 'check');
    // Words dropped to find it ("Cote Korean Steakhouse" is "Cote"): ask.
    assert.equal(sureness('Cote Korean Steakhouse', { name: 'Cote', category: 'food', similarity: 0.22, distanceM: 80 }), 'check');
    assert.equal(sureness('Café Mogador', { name: 'Cafe Mogador', category: 'food', similarity: 0.8, distanceM: 50 }), 'sure');
    assert.equal(sureness('Mokyo', { name: 'Mokyo', category: 'shop', similarity: 1, distanceM: 200 }), 'check');
    assert.equal(sureness('Joe’s Pizza', { name: 'Joe’s Shanghai', category: 'food', similarity: 0.4, distanceM: 600 }), 'check');
    assert.equal(sureness('Lilia', null), 'none');
  });
});
