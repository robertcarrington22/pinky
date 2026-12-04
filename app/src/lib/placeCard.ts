// The place card's sections from a place's summary: what the scraper (scripts/enrich, summarize)
// found and checked about a place. Spec reviewed by Robert, Dec 3, 2026 (docs/DESIGN.md §21).
//
// The one rule: a section shows only if its data exists and passes its check. No placeholders, no
// "unknown", no empty boxes; when data is missing, the card closes up. The scraper already applies
// the checks (website trust, photo judging, hours parsing, good-to-know wording), so this only
// decides what to show from what's there, in the spec's order. Pure, so it's tested.
import { clock, hoursAt, hoursLine, type Span, type Week, type When } from './hours.ts';

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
type DayKey = (typeof DAY_KEYS)[number];

/** A place's summary as the scraper writes it (scripts/enrich/summarize.py, card output). */
export type PlaceSummary = {
  /** The venue's own site, already trusted. */
  website?: string;
  /** The venue's phone (never a health-department filing). */
  phone?: string;
  /** Instagram handle, without the @. */
  instagram?: string;
  /** The cover the scraper picked: a photo (the site's or Commons'), logo art, or the logo badge. */
  cover?: { url: string; kind: 'photo' | 'logo_art' | 'logo_badge'; credit: string; theme_color?: string };
  /** "Italian · West Village": the scraper's kind line, when it has one. */
  kind_line?: string;
  /** From the current Michelin Guide only. */
  michelin?: { award: 1 | 2 | 3 | 'bib'; url: string };
  /** Each day's opening spans, local time, "HH:MM"; a close before the open is past midnight. */
  hours?: Partial<Record<DayKey, [string, string][]>>;
  /** "Weekdays from 11 AM, weekends from 10 AM": static; the app adds "Open · until 11 PM" itself. */
  hours_pattern?: string;
  booking?: { url: string; provider: string };
  order?: { url: string; provider: string };
  /** One menu link and its host; `menu_urls` holds the rest when a site has several menus. */
  menu_url?: string;
  menu_host?: string;
  menu_urls?: string[];
  /** Photos that passed the photo check, best first. */
  photos?: { url: string; alt?: string; credit?: string }[];
  /** A line in the venue's own words; `credit` is the site's host. */
  quote?: { text: string; credit: string; url: string };
  /** Plain sentences, in display order. */
  good_to_know?: { text: string; source: string }[];
  /** In display order. A label that already says its finding ("Health inspection: A, Oct 2025")
   * reads "… (NYC Health)"; a bare one ("drinks") reads "drinks: State Liquor Authority". */
  small_print?: { label: string; source: string }[];
};

export type ActionKey = 'list' | 'send' | 'website' | 'directions' | 'call';

export type CardModel = {
  kindLine: string | null;
  cover: { url: string; fill: boolean; tint: string | null; credit: string } | null;
  michelin: { stars: string | null; label: string; spoken: string; url: string } | null;
  instagram: string | null;
  actions: ActionKey[];
  hours: { line: string; open: boolean; pattern: string | null } | null;
  rows: { key: 'book' | 'order' | 'menu'; label: string; sub: string | null; url: string }[];
  photos: { url: string; alt: string }[];
  photosLine: string | null;
  about: { text: string; host: string; url: string } | null;
  goodToKnow: string[];
  phone: { shown: string; tel: string } | null;
  smallPrint: string | null;
};

const NAMES: Record<string, string> = {
  resy: 'Resy',
  opentable: 'OpenTable',
  tock: 'Tock',
  sevenrooms: 'SevenRooms',
  yelp: 'Yelp',
  doordash: 'DoorDash',
  ubereats: 'Uber Eats',
  grubhub: 'Grubhub',
  seamless: 'Seamless',
  caviar: 'Caviar',
  toast: 'Toast',
  chownow: 'ChowNow',
  square: 'Square',
  clover: 'Clover',
  slice: 'Slice',
  owner: 'Owner',
  popmenu: 'Popmenu',
  bentobox: 'BentoBox',
};

/** "resy" -> "Resy"; an unknown provider keeps its own name, capitalized. */
export function providerName(p: string): string {
  return NAMES[p.toLowerCase()] ?? p.charAt(0).toUpperCase() + p.slice(1);
}

function minutes(t: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m || Number(m[1]) > 24 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** The summary's hours as a Week (Monday first), or null if any span doesn't read cleanly. */
export function weekFromDays(days: PlaceSummary['hours']): Week | null {
  if (!days) return null;
  let any = false;
  const week: Week = [];
  for (const k of DAY_KEYS) {
    const spans: Span[] = [];
    for (const pair of days[k] ?? []) {
      const o = minutes(pair[0]);
      let c = minutes(pair[1]);
      if (o === null || c === null) return null;
      if (c <= o) c += 1440; // past midnight
      spans.push([o, c]);
      any = true;
    }
    week.push(spans.sort((a, b) => a[0] - b[0]));
  }
  return any ? week : null;
}

/** "Every day from 11 AM", "Weekdays from noon, weekends from 11 AM", else null (no subline). */
export function hoursPattern(week: Week): string | null {
  const opens = week.map((d) => (d.length ? d[0][0] : null));
  if (opens.some((o) => o === null)) return null;
  const [mon, , , , fri, sat, sun] = opens as number[];
  if (opens.every((o) => o === mon)) return `Every day from ${clock(mon)}`;
  const weekdays = opens.slice(0, 5).every((o) => o === mon);
  if (weekdays && sat === sun && mon === fri) return `Weekdays from ${clock(mon)}, weekends from ${clock(sat)}`;
  return null;
}

/** "(212) 255-1962" for a US number; anything else as given. */
export function formatPhone(raw: string): { shown: string; tel: string } | null {
  const digits = raw.replace(/[^\d+]/g, '');
  if (digits.replace(/\D/g, '').length < 7) return null;
  const us = /^(?:\+?1)?(\d{3})(\d{3})(\d{4})$/.exec(digits);
  return us ? { shown: `(${us[1]}) ${us[2]}-${us[3]}`, tel: `+1${us[1]}${us[2]}${us[3]}` } : { shown: raw.trim(), tel: digits };
}

/** "Photo: viacarota.com", "Photo: Arnold Gatilao, CC BY 2.0", "Logo: viacarota.com". */
function coverCredit(kind: string, credit: string): string {
  const who = credit.replace(/\s*\/\s*Wikimedia Commons/i, '').replace(/^(photo|logo):\s*/i, '');
  return `${kind.startsWith('logo') ? 'Logo' : 'Photo'}: ${who}`;
}

/** "https://www.tavernonjane.com/menu" -> "tavernonjane.com". */
function hostOf(url: string): string | null {
  const m = /^https?:\/\/(?:www\.)?([^/?#]+)/i.exec(url);
  return m ? m[1].toLowerCase() : null;
}

const HANDLE = /^[A-Za-z0-9._]{1,30}$/;

/** What the card shows for this place, top to bottom. With no summary, only the actions. */
export function cardModel(sum: PlaceSummary | undefined, at: When): CardModel {
  const s = sum ?? {};
  const week = weekFromDays(s.hours);
  const phone = s.phone ? formatPhone(s.phone) : null;
  const handle = s.instagram?.replace(/^@/, '').trim();
  const photos = (s.photos ?? []).filter((x) => x.url);
  const stripHost = photos[0]?.credit ?? s.quote?.credit ?? null;
  const strip = photos.length >= 3 ? photos.slice(0, 5) : [];
  const m = s.michelin;
  const menuUrl = s.menu_url ?? s.menu_urls?.[0];
  const stars = m && m.award !== 'bib' ? '★'.repeat(m.award) : null;
  return {
    kindLine: s.kind_line?.trim() || null,
    cover: s.cover?.url
      ? { url: s.cover.url, fill: s.cover.kind !== 'logo_badge', tint: s.cover.kind === 'logo_badge' ? (s.cover.theme_color ?? null) : null, credit: coverCredit(s.cover.kind, s.cover.credit) }
      : null,
    michelin: m
      ? {
          stars,
          label: stars ? 'Michelin' : 'Michelin Bib Gourmand',
          spoken: stars ? `${['One', 'Two', 'Three'][(m.award as number) - 1]} Michelin star${m.award === 1 ? '' : 's'}` : 'Michelin Bib Gourmand',
          url: m.url,
        }
      : null,
    instagram: handle && HANDLE.test(handle) ? handle : null,
    actions: ['list', 'send', s.website ? 'website' : 'directions', ...(phone ? (['call'] as const) : [])],
    hours: week ? { line: hoursLine(week, at), open: hoursAt(week, at).open, pattern: s.hours_pattern?.trim() || hoursPattern(week) } : null,
    rows: [
      ...(s.booking ? [{ key: 'book' as const, label: `Book on ${providerName(s.booking.provider)}`, sub: null, url: s.booking.url }] : []),
      ...(s.order ? [{ key: 'order' as const, label: 'Order pickup', sub: providerName(s.order.provider), url: s.order.url }] : []),
      ...(menuUrl ? [{ key: 'menu' as const, label: 'See the menu', sub: s.menu_host ?? hostOf(menuUrl), url: menuUrl }] : []),
    ],
    photos: strip.map((x, i) => ({ url: x.url, alt: x.alt ?? `Photo ${i + 1} of ${strip.length}${stripHost ? ` from ${stripHost}` : ''}` })),
    photosLine: strip.length && stripHost ? `${strip.length} photos from ${stripHost}` : null,
    about: s.quote?.text ? { text: s.quote.text, host: s.quote.credit, url: s.quote.url } : null,
    goodToKnow: (s.good_to_know ?? []).map((g) => g.text).filter(Boolean),
    phone,
    smallPrint: s.small_print?.length ? s.small_print.map((x) => (x.label.includes(':') ? `${x.label} (${x.source})` : `${x.label}: ${x.source}`)).join(' · ') : null,
  };
}
