// Import from Beli (Robert, Dec 2, 2026: "would love an 'import from beli' button", "i dont want
// pinky users to have to screen shot their beli lists", "go with on the phone"). Someone screen
// records their Beli list while scrolling; Apple's text recognition reads each frame on the phone
// (modules/screen-text) and hands over lines of text with where they sit on the screen. This
// file turns those lines into Beli's rows and decides how sure each match is. Pure: no React
// Native, so node --test covers it.
//
// A Beli row, as of Dec 2026:
//   1. King Sushi                    (10.0)   <- rank and name on the left, score in a circle
//   $$$ • Sushi                                <- price and cuisine (price can be missing)
//   🍴 • Jackson, WY                           <- neighborhood, borough (or city, state)
//   1880 mi • Open • Closes 9:00 PM            <- distance and hours: ignored
// The rank is the row's key: every frame that shows rank 12 is a vote on what rank 12 says, so a
// misread in one frame loses to the frames that read it right, and missing ranks show exactly
// which part of the list the recording skipped.

import { BOROUGH_CENTERS, NEIGHBORHOODS } from './neighborhoods.ts';
import type { Category, LatLng, Neighborhood } from './types.ts';

/** One line Apple read, in screen fractions from the top left (0–1). */
export type Line = { text: string; confidence: number; x: number; y: number; w: number; h: number };
export type Frame = { t: number; lines: Line[] };

/** One row as read in one frame. */
export type RowRead = { rank: number; name: string; score: number | null; price: number | null; cuisine: string | null; area: string | null; weight: number };

/** One row of the list after every frame voted. */
export type BeliRow = {
  rank: number;
  name: string;
  /** Beli's 0–10 score; null on a Want to Try list. */
  score: number | null;
  price: number | null;
  cuisine: string | null;
  /** "East Village, Manhattan", "Jackson, WY". */
  area: string | null;
  /** How many frames showed this row. */
  seen: number;
  /** Did the name look cut off ("Le Coucou Restaur…")? */
  truncated: boolean;
};

// "12. Via Carota"; never the clock ("10:15") or a price.
const RANK = /^(\d{1,4})\s*[.,]\s*(\S.*)$/;
const RANK_ALONE = /^(\d{1,4})\s*[.,]?$/;
const DISTANCE = /^\d[\d.,]*\s*(mi|ft|km|m)\s*([•·]|$)|[•·]\s*(Open|Closed|Opens|Closes)\b/i;
const PRICE = /^(\${1,4})\s*[•·.\-|]?\s*(.*)$/;
// Leading bits that aren't words: the fork-and-knife icon reads as "Y1", "|", "¥I" and the like.
const ICON_LEAD = /^[^A-Za-z0-9$]*?(?:[A-Za-z0-9]{0,2}[^A-Za-z0-9\s$]*\s*)?[•·]\s*/;

// Beli's own buttons that float over the list.
const CHROME = /^(view map|map|filters?|share)$/i;

const middle = (l: Line) => l.y + l.h / 2;

/** "10.0", "9.8", "9,8": a Beli score, or null. */
export function readScore(text: string): number | null {
  const t = text.replace(/[^0-9.,]/g, '').replace(',', '.');
  if (!/^(10(\.0)?|\d\.\d)$/.test(t)) return null;
  const v = Number(t);
  return v >= 0 && v <= 10 ? v : null;
}

const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s•·\-|]+|[\s•·\-|]+$/g, '').trim();

/** Lines on the left that sit on the same baseline become one ("12." + "Via Carota"). */
function joinBaselines(lines: Line[]): Line[] {
  const left = lines.filter((l) => l.x < 0.72 && !CHROME.test(l.text.trim())).sort((a, b) => a.y - b.y || a.x - b.x);
  const out: Line[] = [];
  for (const l of left) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(middle(prev) - middle(l)) < Math.min(prev.h, l.h) * 0.5 && l.x > prev.x) {
      out[out.length - 1] = {
        text: `${prev.text} ${l.text}`,
        confidence: Math.min(prev.confidence, l.confidence),
        x: prev.x,
        y: Math.min(prev.y, l.y),
        w: l.x + l.w - prev.x,
        h: Math.max(prev.h, l.h),
      };
    } else out.push(l);
  }
  return out;
}

/** The rows one frame shows, including rows cut off at the top or bottom (they still vote). */
export function parseFrame(lines: Line[]): RowRead[] {
  const left = joinBaselines(lines);
  const scores = lines.filter((l) => l.x >= 0.65).map((l) => ({ l, v: readScore(l.text) })).filter((s) => s.v !== null);
  const starts: { i: number; rank: number; name: string }[] = [];
  left.forEach((l, i) => {
    const text = l.text.trim();
    if (l.x > 0.25 || DISTANCE.test(text)) return;
    const m = RANK.exec(text);
    if (!m || RANK_ALONE.test(text) || Number(m[1]) < 1) return;
    const name = clean(m[2]);
    if (!/\p{L}/u.test(name) || /^\$/.test(name)) return;
    starts.push({ i, rank: Number(m[1]), name });
  });
  const rows: RowRead[] = [];
  starts.forEach((s, k) => {
    const head = left[s.i];
    const end = k + 1 < starts.length ? starts[k + 1].i : left.length;
    const below = left.slice(s.i + 1, end).filter((l) => !DISTANCE.test(l.text.trim()));
    let price: number | null = null;
    let cuisine: string | null = null;
    let area: string | null = null;
    for (const l of below.slice(0, 3)) {
      const text = l.text.trim();
      const pm = PRICE.exec(text);
      if (pm && price === null && cuisine === null) {
        price = pm[1].length;
        cuisine = clean(pm[2]) || null;
      } else if (area === null && (ICON_LEAD.test(text) || cuisine !== null || price !== null)) {
        area = clean(text.replace(ICON_LEAD, '')) || null;
      } else if (cuisine === null) {
        cuisine = clean(text) || null;
      }
    }
    // The score's circle sits level with the name.
    const rowH = head.h * 5;
    let best: { v: number; d: number } | null = null;
    for (const sc of scores) {
      const d = Math.abs(middle(sc.l) - middle(head));
      if (d < rowH * 0.35 && (!best || d < best.d)) best = { v: sc.v!, d };
    }
    rows.push({ rank: s.rank, name: s.name, score: best?.v ?? null, price, cuisine, area, weight: head.confidence });
  });
  return rows;
}

function vote<T>(tally: Map<string, { value: T; weight: number }>, key: string, value: T, weight: number) {
  const cur = tally.get(key);
  if (cur) cur.weight += weight;
  else tally.set(key, { value, weight });
}
const winner = <T>(tally: Map<string, { value: T; weight: number }>): T | null => {
  let best: { value: T; weight: number } | null = null;
  for (const v of tally.values()) if (!best || v.weight > best.weight) best = v;
  return best ? best.value : null;
};

type Tallies = {
  seen: number;
  name: Map<string, { value: string; weight: number }>;
  score: Map<string, { value: number; weight: number }>;
  price: Map<string, { value: number; weight: number }>;
  cuisine: Map<string, { value: string; weight: number }>;
  area: Map<string, { value: string; weight: number }>;
};

/** Every frame's rows, voted into one list in Beli's order. */
export function stitch(frames: Frame[]): BeliRow[] {
  const byRank = new Map<number, Tallies>();
  for (const f of frames) {
    for (const r of parseFrame(f.lines)) {
      let t = byRank.get(r.rank);
      if (!t) {
        t = { seen: 0, name: new Map(), score: new Map(), price: new Map(), cuisine: new Map(), area: new Map() };
        byRank.set(r.rank, t);
      }
      const w = Math.max(0.05, r.weight);
      t.seen += 1;
      vote(t.name, r.name.toLowerCase(), r.name, w);
      if (r.score !== null) vote(t.score, String(r.score), r.score, w);
      if (r.price !== null) vote(t.price, String(r.price), r.price, w);
      if (r.cuisine) vote(t.cuisine, r.cuisine.toLowerCase(), r.cuisine, w);
      if (r.area) vote(t.area, r.area.toLowerCase(), r.area, w);
    }
  }
  return [...byRank.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([rank, t]) => {
      const raw = winner(t.name) ?? '';
      const truncated = /(…|\.\.\.)$/.test(raw);
      return {
        rank,
        name: raw.replace(/\s*(…|\.\.\.)$/, ''),
        score: winner(t.score),
        price: winner(t.price),
        cuisine: winner(t.cuisine),
        area: winner(t.area),
        seen: t.seen,
        truncated,
      };
    })
    .filter((r) => r.name.length > 0);
}

/** Ranks the recording skipped, as runs: [[45, 52], [118, 118]]. */
export function missingRanks(rows: BeliRow[]): [number, number][] {
  const have = new Set(rows.map((r) => r.rank));
  const top = rows.reduce((m, r) => Math.max(m, r.rank), 0);
  const runs: [number, number][] = [];
  for (let n = 1; n <= top; n++) {
    if (have.has(n)) continue;
    const last = runs[runs.length - 1];
    if (last && last[1] === n - 1) last[1] = n;
    else runs.push([n, n]);
  }
  return runs;
}

/** Fold for comparing names: no accents, no punctuation, lower case. */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const BOROUGHS: Record<string, Neighborhood['borough']> = {
  manhattan: 'Manhattan',
  brooklyn: 'Brooklyn',
  queens: 'Queens',
  bronx: 'Bronx',
  'the bronx': 'Bronx',
  'staten island': 'Staten Island',
};

export type Where = { inCity: true; center: LatLng; radiusM: number } | { inCity: false };

/**
 * Where to look for a row's place, from Beli's "Neighborhood, Borough". A New York row we can't
 * place more closely looks across its borough, or the whole city; anything else ("Jackson, WY",
 * "Paris, France") is outside New York and isn't on Pinky yet.
 */
export function whereIs(area: string | null, cityCenter: LatLng): Where {
  if (!area) return { inCity: true, center: cityCenter, radiusM: 30000 };
  const parts = area.split(',').map((p) => fold(p)).filter(Boolean);
  const last = parts[parts.length - 1] ?? '';
  const borough = BOROUGHS[last];
  if (!borough) {
    if (/^(new york|nyc|new york city)$/.test(last) || (last === 'ny' && /^(new york|nyc|manhattan|brooklyn|queens)/.test(parts[0] ?? ''))) {
      return { inCity: true, center: cityCenter, radiusM: 30000 };
    }
    return { inCity: false };
  }
  const hood = parts.length > 1 ? parts[0] : null;
  if (hood) {
    const n = NEIGHBORHOODS.find((x) => x.borough === borough && (fold(x.name) === hood || fold(x.area) === hood));
    if (n) return { inCity: true, center: n.center, radiusM: 2500 };
  }
  return { inCity: true, center: BOROUGH_CENTERS[borough], radiusM: borough === 'Manhattan' ? 9000 : 14000 };
}

/** What the directory sent back for a row. */
export type Candidate = { name: string; category: Category; similarity: number; distanceM: number };

export type Sureness = 'sure' | 'check' | 'none';

const FOODISH = new Set<Category>(['food', 'coffee', 'bar']);
const LITTLE = new Set(['the', 'and', 'a', 'an', 'of', 'nyc', 'restaurant', 'bar', 'cafe', 'kitchen', 'ny']);
const words = (s: string) => fold(s).split(' ').filter((w) => w && !LITTLE.has(w));

/**
 * How sure is this match? Sure: the same name (or one name is the other plus a word or two,
 * "Kampai Sushi" and "Kampai Sushi Bar") at a place to eat or drink. Check: close but not the
 * same, a one-word name the directory carries on with, or a place that isn't a restaurant, bar or
 * café; the person says yes or no. None: nothing close.
 */
export function sureness(name: string, c: Candidate | null): Sureness {
  if (!c) return 'none';
  const a = words(name);
  const b = words(c.name);
  const same = fold(name) === fold(c.name);
  const within = a.length > 0 && b.length > 0 && (a.every((w) => b.includes(w)) || b.every((w) => a.includes(w)));
  // One word is a thin clue: "Lila" (a misread "Lilia") also starts "Lila Gans". Ask.
  const thin = a.length === 1 && b.length > 1;
  const food = FOODISH.has(c.category);
  if ((same || (within && !thin && c.similarity >= 0.4)) && food) return 'sure';
  if (c.similarity >= 0.75 && food) return 'sure';
  if (c.similarity >= 0.35 || within) return 'check';
  return 'none';
}

/** Is this a Want to Try list (rows without scores)? */
export const isWantList = (rows: BeliRow[]) => rows.length > 0 && rows.filter((r) => r.score !== null).length < rows.length * 0.2;
