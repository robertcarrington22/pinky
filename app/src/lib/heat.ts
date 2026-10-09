// Score as temperature on your own map: the palest ice blue is a 0, blues deepen
// toward "meh", 5 is a warm gray, and warm earth tones deepen from sand through
// terracotta to oxblood at a 10 (never pink). The places you love burn;
// the ones you didn't fade into the map. Blue-vs-red plus the lightness ramp
// stay readable for red-green colorblind people (unlike red/amber/green).

type Stop = { fill: string; ink: string; edge: string };

const DARK_INK = '#1C2733';
const LIGHT_INK = '#FFFFFF';

// fill, glyph ink (for contrast), edge (keeps pale markers findable on a light map)
const STOPS: Stop[] = [
  { fill: '#E4EEF8', ink: DARK_INK, edge: '#A9C6E3' }, // 0
  { fill: '#CFE1F3', ink: DARK_INK, edge: '#93B8DD' }, // 1
  { fill: '#B2D0EC', ink: DARK_INK, edge: '#7FA9D6' }, // 2
  { fill: '#8CB8E2', ink: DARK_INK, edge: '#5F93CB' }, // 3
  { fill: '#4F8FCC', ink: LIGHT_INK, edge: '#3A76B0' }, // 4
  { fill: '#B8B2A8', ink: DARK_INK, edge: '#948E84' }, // 5 neutral
  { fill: '#EBC48E', ink: '#3A2408', edge: '#CFA568' }, // 6
  { fill: '#DE9150', ink: '#3A1A08', edge: '#C07434' }, // 7
  { fill: '#C55A30', ink: LIGHT_INK, edge: '#A4431D' }, // 8
  { fill: '#9E3420', ink: LIGHT_INK, edge: '#7E2414' }, // 9
  { fill: '#6E1A14', ink: LIGHT_INK, edge: '#52100B' }, // 10
];

/** A score's colors. Tenths blend between the two whole stops around them. */
export function heat(score: number): Stop {
  const s = Math.max(0, Math.min(10, score));
  const lo = Math.floor(s);
  const t = s - lo;
  if (t < 0.001 || lo >= 10) return STOPS[lo];
  const a = STOPS[lo];
  const b = STOPS[lo + 1];
  const fill = mix(a.fill, b.fill, t);
  // Whichever glyph ink reads better on the blended fill.
  const ink = contrast(fill, a.ink) >= contrast(fill, b.ink) ? a.ink : b.ink;
  return { fill, ink, edge: mix(a.edge, b.edge, t) };
}

/**
 * The score's color as large text on `bg`: the fill, or its edge when the fill is too
 * pale (cold scores, the neutral 5, sand), deepened toward `ink` if still too faint.
 */
export function heatText(score: number, bg: string, ink: string): string {
  const h = heat(score);
  const best = contrast(h.fill, bg) >= contrast(h.edge, bg) ? h.fill : h.edge;
  return contrast(best, bg) >= 2.5 ? best : mix(best, ink, 0.4);
}

function mix(a: string, b: string, t: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  return (
    '#' +
    [1, 3, 5]
      .map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t))
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/** WCAG relative luminance of a #RRGGBB color. */
export function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
