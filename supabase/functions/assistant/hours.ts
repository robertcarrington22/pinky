// Opening hours from place_facts.hours ({"mon": [["17:00","23:00"]], ...}; a close at or before
// the open runs past midnight) and New York's clock. Pure, tested in hours_test.ts.

export type Week = Partial<Record<Day, [string, string][]>>;
export type Day = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";
export const DAYS: Day[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** A moment in New York: day of week (0 = Sunday) and minutes after midnight. */
export type Clock = { dow: number; minutes: number };

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : NaN;
};

/** New York's day and time for a Date. */
export function nycClock(d = new Date()): Clock {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d).map((p) => [p.type, p.value]),
  );
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return { dow, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** Is it open at that moment? null when we don't know the hours. */
export function openAt(week: Week | null | undefined, at: Clock): boolean | null {
  if (!week || !Object.keys(week).length) return null;
  const today = week[DAYS[at.dow]] ?? [];
  for (const [o, c] of today) {
    const open = toMin(o), close = toMin(c);
    if (close > open ? at.minutes >= open && at.minutes < close : at.minutes >= open) return true;
  }
  // Last night's hours that run past midnight.
  const yesterday = week[DAYS[(at.dow + 6) % 7]] ?? [];
  for (const [o, c] of yesterday) {
    const open = toMin(o), close = toMin(c);
    if (close <= open && at.minutes < close) return true;
  }
  return false;
}

const say = (min: number) => {
  const h = Math.floor(min / 60) % 24, m = min % 60;
  const h12 = ((h + 11) % 12) + 1;
  const suffix = h === 0 && m === 0 ? "midnight" : "";
  if (suffix) return suffix;
  return `${h12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
};

/**
 * The hours line for a pick at that moment: "Open till 10:30pm", "Opens 5pm", "Closed Mondays".
 * "" when we don't know the hours.
 */
export function hoursLine(week: Week | null | undefined, at: Clock): string {
  if (!week || !Object.keys(week).length) return "";
  const today = week[DAYS[at.dow]] ?? [];
  if (!today.length) {
    const prev = week[DAYS[(at.dow + 6) % 7]] ?? [];
    const late = prev.find(([o, c]) => toMin(c) <= toMin(o) && at.minutes < toMin(c));
    return late ? `Open till ${say(toMin(late[1]))}` : `Closed ${DAY_NAMES[at.dow]}s`;
  }
  for (const [o, c] of today) {
    const open = toMin(o), close = toMin(c);
    const overnight = close <= open;
    if (at.minutes < open) return `Opens ${say(open)}`;
    if (overnight || at.minutes < close) return `Open till ${say(close)}`;
  }
  return "Closed by then";
}
