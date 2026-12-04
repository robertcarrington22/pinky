// Opening hours from OpenStreetMap's `opening_hours` tag (docs/PLACE_DATA.md), read the common
// way New York's places write them: "Mo-Fr 11:00-22:00; Sa,Su 10:00-23:00", "18:00-04:00" (past
// midnight), "24/7", "Mo off". Anything unusual (months, holidays only, sunrise) and we say
// nothing rather than guess. Pure, so it's tested.

/** Monday first, like OSM. */
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;
const DAY_WORDS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Minutes from the day's midnight; a close past midnight is over 1440. */
export type Span = [open: number, close: number];
/** One list of spans per weekday, Monday first. */
export type Week = Span[][];

function dayIndex(d: string): number {
  return DAYS.indexOf(d as (typeof DAYS)[number]);
}

function days(sel: string): number[] | null {
  const out = new Set<number>();
  for (const part of sel.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))?$/);
    if (!m) return null;
    const a = dayIndex(m[1]);
    const b = m[2] ? dayIndex(m[2]) : a;
    for (let i = a; ; i = (i + 1) % 7) {
      out.add(i);
      if (i === b) break;
    }
  }
  return [...out];
}

function minutes(t: string): number | null {
  const m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mm = Number(m[2]);
  return h > 48 || mm > 59 ? null : h * 60 + mm;
}

function spans(sel: string): Span[] | null {
  const out: Span[] = [];
  for (const part of sel.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\+?$/);
    if (!m) return null;
    const open = minutes(m[1]);
    let close = minutes(m[2]);
    if (open === null || close === null) return null;
    if (close <= open) close += 1440; // past midnight
    out.push([open, close]);
  }
  return out.length ? out : null;
}

/** The week's hours, or null when we can't read them for sure. */
export function parseHours(raw: string | null | undefined): Week | null {
  if (!raw) return null;
  // Several schedules joined with "||" (a fallback) or labeled with "comments": the first plain one.
  let s = raw.split('||')[0].replace(/"[^"]*"/g, '').trim();
  if (!s) return null;
  if (/^24\/7$/.test(s)) return DAYS.map(() => [[0, 1440]]);
  // Holidays don't change a normal week here; anything else unusual, we don't guess.
  s = s.replace(/(^|;)\s*PH\s+(off|closed|\d[^;]*)/g, '$1').replace(/\s*,\s*PH\b/g, '');
  if (/[A-Z][a-z]{2}\b(?!:)|sunrise|sunset|week|\[|SH/.test(s.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su)\b/g, ''))) return null;
  const week: Week = DAYS.map(() => []);
  let any = false;
  // A rule: optional days, then times or off. Rules are separated by ";" or by ", " before a new day.
  // A ", " before a day starts a new rule only after a rule with times ("Mo-We 12:00-22:00, Th-Sa
  // 12:00-24:00"); otherwise it's a list of days ("Mo-Th, Su 10:00-04:00").
  const rules: string[] = [];
  for (const group of s.split(';')) {
    let cur = '';
    for (const chunk of group.split(/,\s*(?=(?:Mo|Tu|We|Th|Fr|Sa|Su)\b)/)) {
      if (cur && /\d:\d{2}|off|closed/i.test(cur)) {
        rules.push(cur);
        cur = chunk;
      } else cur = cur ? `${cur}, ${chunk}` : chunk;
    }
    if (cur.trim()) rules.push(cur);
  }
  for (const rule of rules.map((r) => r.trim()).filter(Boolean)) {
    const m = rule.match(/^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?\s*,?\s*)+)?\s*(.*)$/);
    if (!m) return null;
    const ds = m[1] ? days(m[1].trim().replace(/,$/, '')) : [0, 1, 2, 3, 4, 5, 6];
    if (!ds) return null;
    const rest = m[2].trim();
    if (/^(off|closed)$/i.test(rest)) {
      for (const d of ds) week[d] = [];
      any = true;
      continue;
    }
    const sp = spans(rest);
    if (!sp) return null;
    for (const d of ds) week[d] = sp; // a later rule for the same day replaces an earlier one
    any = true;
  }
  return any ? week : null;
}

/** A moment in the city's own time: weekday (Monday 0) and minutes since midnight. */
export type When = { day: number; minute: number };

/** The city's weekday and time for a date (hours are local time there). */
export function whenIn(date: Date, timeZone: string): When {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday'));
  return { day: day < 0 ? 0 : day, minute: Number(get('hour')) * 60 + Number(get('minute')) };
}

export type HoursNow =
  | { open: true; until: number | null; late: boolean }
  | { open: false; opens: { day: number; minute: number } | null };

/** Open right now? Until when, or when it opens next (within a week). */
export function hoursAt(week: Week, at: When): HoursNow {
  if (week.every((d) => d.length === 1 && d[0][0] === 0 && d[0][1] >= 1440)) return { open: true, until: null, late: true };
  const yesterday = (at.day + 6) % 7;
  for (const [, c] of week[yesterday]) if (c > 1440 && at.minute < c - 1440) return { open: true, until: c, late: true };
  for (const [o, c] of week[at.day]) if (at.minute >= o && at.minute < c) return { open: true, until: c, late: c > 23 * 60 };
  for (let k = 0; k < 7; k++) {
    const d = (at.day + k) % 7;
    const next = week[d].map(([o]) => o).filter((o) => k > 0 || o > at.minute).sort((a, b) => a - b)[0];
    if (next !== undefined) return { open: false, opens: { day: d, minute: next } };
  }
  return { open: false, opens: null };
}

/** "11 PM", "4:30 AM", "midnight". */
export function clock(minute: number): string {
  const m = ((minute % 1440) + 1440) % 1440;
  if (m === 0) return 'midnight';
  if (m === 720) return 'noon';
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h % 12 === 0 ? 12 : h % 12}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "Open · until 11 PM", "Open 24 hours", "Closed · opens 5:30 PM", "Closed · opens Tue 5 PM". */
export function hoursLine(week: Week, at: When): string {
  const h = hoursAt(week, at);
  if (h.open) return h.until === null ? 'Open 24 hours' : `Open · until ${clock(h.until)}`;
  if (!h.opens) return 'Closed';
  const when = h.opens.day === at.day ? clock(h.opens.minute) : h.opens.day === (at.day + 1) % 7 ? `tomorrow ${clock(h.opens.minute)}` : `${DAY_WORDS[h.opens.day]} ${clock(h.opens.minute)}`;
  return `Closed · opens ${when}`;
}

/** Open past 11 PM on this weekday (for "open late" in search). */
export function openLate(week: Week, day: number): boolean {
  return week[day].some(([, c]) => c > 23 * 60);
}

/**
 * For a list row: "open until 11 PM" or "open 24 hours" when it's open now, else null
 * (closed, or hours we can't read: those aren't "open now").
 */
export function openNowLabel(raw: string | null | undefined, at: When): string | null {
  const week = parseHours(raw);
  if (!week) return null;
  const h = hoursAt(week, at);
  if (!h.open) return null;
  return h.until === null ? 'open 24 hours' : `open until ${clock(h.until)}`;
}
