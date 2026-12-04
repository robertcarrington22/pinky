// "Share → Pinky" (Robert, Oct 19, 2026: "i love the save from instagram or tik tok feature").
// Something shared into Pinky (a TikTok or Instagram link, an Apple or Google Maps link, a web
// page, or plain text) becomes a guess at which place it's about: names to search for, a
// spot when the link carries one, and a neighborhood when the caption names one. Pure, so it's
// tested; the screen (app/save.tsx) searches the directory with these. No paid data, and no
// scraping: Instagram posts are read only as far as what was shared with us.
import type { LatLng } from './types.ts';

export type SharedSource = 'tiktok' | 'instagram' | 'apple_maps' | 'google_maps' | 'web' | 'text';

export type Shared = {
  source: SharedSource;
  url?: string;
  /** The words that came with it: a caption, a page title, or the text itself. */
  caption?: string;
  /** Places it might be about, best first. */
  names: string[];
  /** @handles in the caption (often the place's own account). */
  handles: string[];
  /** The spot, when a maps link carries it. */
  coord?: LatLng;
};

const URL_RE = /https?:\/\/[^\s<>"']+/i;

export function sourceOf(url: string | undefined): SharedSource {
  if (!url) return 'text';
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return 'text';
  }
  if (/(^|\.)tiktok\.com$/.test(host)) return 'tiktok';
  if (/(^|\.)instagram\.com$/.test(host) || host === 'instagr.am') return 'instagram';
  if (host === 'maps.apple.com' || host === 'maps.apple') return 'apple_maps';
  if (host === 'maps.app.goo.gl' || host === 'goo.gl' || /(^|\.)google\.[a-z.]+$/.test(host) && /\/maps/.test(url)) return 'google_maps';
  return 'web';
}

function coordFrom(s: string | null | undefined): LatLng | undefined {
  const m = s?.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  if (!m) return undefined;
  const latitude = Number(m[1]);
  const longitude = Number(m[2]);
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : undefined;
}

const clean = (s: string) =>
  s
    .replace(/\+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s"'“”‘’.,:;|–—-]+|[\s"'“”‘’.,:;|–—-]+$/g, '')
    .trim();

/** What an Apple or Google Maps link says: the name and the spot. */
export function fromMapsLink(url: string): { name?: string; coord?: LatLng } {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return {};
  }
  const q = u.searchParams;
  if (u.hostname.toLowerCase().startsWith('maps.apple')) {
    const name = q.get('name') ?? q.get('q') ?? undefined;
    return {
      name: name ? clean(decodeURIComponent(name)) : undefined,
      coord: coordFrom(q.get('coordinate')) ?? coordFrom(q.get('ll')) ?? coordFrom(q.get('sll')),
    };
  }
  // Google: /maps/place/Lilia/@40.71,-73.95,17z or ?q=Lilia
  const place = u.pathname.match(/\/maps\/place\/([^/]+)/);
  const name = place ? decodeURIComponent(place[1]) : (q.get('q') ?? q.get('query') ?? undefined);
  const at = u.pathname.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  return {
    name: name && !coordFrom(name) ? clean(name) : undefined,
    coord: at ? { latitude: Number(at[1]), longitude: Number(at[2]) } : coordFrom(name),
  };
}

// Words that start sentences or describe, not names.
const NOT_NAMES = new Set(
  'The A An This That These Those It Its I We You My Our Best Worth Must Try Tried Got Get New York NYC Brooklyn Manhattan Queens Bronx Staten Island Here Go Went Come Came Just Not If So And Or But With For To From At In On Of By Tag Save Follow Link Bio Comment Part Day Night Date Friday Saturday Sunday Monday Tuesday Wednesday Thursday'.split(
    ' ',
  ),
);

/** Names a caption is probably about, best first. */
export function namesInCaption(caption: string): { names: string[]; handles: string[] } {
  const names: string[] = [];
  const add = (s: string | undefined) => {
    const n = s ? clean(s.replace(/#\w+/g, '')) : '';
    if (n.length >= 3 && n.length <= 60 && !names.some((x) => x.toLowerCase() === n.toLowerCase())) names.push(n);
  };
  // 1. A pin line: "📍 Lilia, Williamsburg" or "📍: Lilia | 567 Union Ave".
  for (const m of caption.matchAll(/📍\s*:?\s*([^\n]+)/gu)) add(m[1].split(/\s*[,|•·(]|\s+[–—-]\s+/)[0]);
  // 2. "at Lilia", "from Lilia" (a capitalized name).
  for (const m of caption.matchAll(/\b(?:at|from|called|place is)\s+((?:[A-Z][\w'’&.-]*|&)(?:\s+(?:[A-Z][\w'’&.-]*|&|of|the|de|la|di)){0,4})/g)) {
    const words = m[1].split(/\s+/);
    while (words.length && NOT_NAMES.has(words[words.length - 1])) words.pop();
    if (words.length && !NOT_NAMES.has(words[0])) add(words.join(' '));
  }
  // 3. @handles: the place's own account, often.
  const handles = [...new Set([...caption.matchAll(/@([A-Za-z0-9._]{3,30})/g)].map((m) => m[1].replace(/\.+$/, '').toLowerCase()))];
  // 4. Otherwise, runs of Capitalized Words that aren't sentence filler.
  if (names.length === 0) {
    for (const m of caption.matchAll(/(?:^|[^\w@#])((?:[A-Z][\w'’&.-]+)(?:\s+(?:[A-Z][\w'’&.-]+|&|of|the)){0,3})/g)) {
      const words = m[1].split(/\s+/).filter((w) => !NOT_NAMES.has(w));
      if (words.length) add(words.join(' '));
    }
  }
  return { names: names.slice(0, 5), handles: handles.slice(0, 5) };
}

/**
 * Read what was shared. `text` is everything that came in (it may hold the link and a caption),
 * `url` the link if the sharing app gave one, `title` the page title if it did.
 */
export function parseShared(text?: string | null, url?: string | null, title?: string | null): Shared {
  const link = url ?? text?.match(URL_RE)?.[0] ?? undefined;
  const source = sourceOf(link);
  const rest = clean((text ?? '').replace(URL_RE, ' '));
  const caption = [title, rest].filter((s): s is string => !!s && s.trim().length > 0).join('\n') || undefined;
  const out: Shared = { source, url: link, caption, names: [], handles: [] };
  if (source === 'apple_maps' || source === 'google_maps') {
    const m = fromMapsLink(link!);
    if (m.name) out.names.push(m.name);
    out.coord = m.coord;
  }
  if (caption) {
    const c = namesInCaption(caption);
    for (const n of c.names) if (!out.names.some((x) => x.toLowerCase() === n.toLowerCase())) out.names.push(n);
    out.handles = c.handles;
  }
  out.names = out.names.slice(0, 5);
  return out;
}

/** The neighborhood a caption names, if any (longest name wins: "East Village" over "Village"). */
export function hoodMentioned<T extends { name: string }>(caption: string | undefined, hoods: T[]): T | undefined {
  if (!caption) return undefined;
  const text = ` ${caption.toLowerCase().replace(/[^a-z0-9'’&]+/g, ' ')} `;
  let best: T | undefined;
  for (const h of hoods) {
    const n = h.name.toLowerCase().replace(/[^a-z0-9'’&]+/g, ' ').trim();
    if (n.length >= 4 && text.includes(` ${n} `) && (!best || n.length > best.name.length)) best = h;
  }
  return best;
}

/**
 * Directory results for a name, the likeliest first: the exact name, then names that start with
 * it as a word, then the rest in the order the search gave (nearest and closest spelling first).
 */
export function bestFirst<T extends { name: string }>(results: T[], name: string): T[] {
  const n = name.trim().toLowerCase();
  if (!n) return results;
  const rank = (r: T) => {
    const x = r.name.trim().toLowerCase();
    if (x === n) return 0;
    if (x.startsWith(`${n} `) || x.startsWith(`${n}'`) || x.startsWith(`${n}’`)) return 2;
    if (x.startsWith(`the ${n}`) || x.endsWith(` ${n}`)) return 1;
    return 3;
  };
  return results.map((r, i) => ({ r, i, k: rank(r) })).sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.r);
}

/** "TikTok", "Instagram"… for "Saved from TikTok". */
export function sourceLabel(source: SharedSource): string {
  return { tiktok: 'TikTok', instagram: 'Instagram', apple_maps: 'Apple Maps', google_maps: 'Google Maps', web: 'the web', text: 'a message' }[source];
}

/** The private note kept with the place, so you can find it again by where you saw it. */
export function savedNote(s: Shared): string {
  const caption = s.caption ? ` “${s.caption.length > 140 ? `${s.caption.slice(0, 139).trimEnd()}…` : s.caption}”` : '';
  return `Saved from ${sourceLabel(s.source)}.${caption}${s.url ? `\n${s.url}` : ''}`.slice(0, 500);
}
