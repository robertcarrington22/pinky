// Score as temperature on your own map: the palest ice blue is a 0, blues deepen
// toward "meh", 5 is neutral, and reds deepen to a 10. The places you love burn;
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
  { fill: '#B4AEBD', ink: DARK_INK, edge: '#8E879A' }, // 5 neutral
  { fill: '#F5B2A3', ink: '#40140E', edge: '#E08B78' }, // 6
  { fill: '#EE7C64', ink: '#40140E', edge: '#D65E45' }, // 7
  { fill: '#DE4B35', ink: LIGHT_INK, edge: '#BD3420' }, // 8
  { fill: '#BE2620', ink: LIGHT_INK, edge: '#981812' }, // 9
  { fill: '#8C1013', ink: LIGHT_INK, edge: '#6A080B' }, // 10
];

export function heat(score: number): Stop {
  return STOPS[Math.max(0, Math.min(10, Math.round(score)))];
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
