const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "Sep 12" for an ISO date (YYYY-MM-DD), read as a calendar day, not a timestamp. */
export function shortDate(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

export function monthName(iso: string): string {
  return LONG[Number(iso.slice(5, 7)) - 1];
}

/**
 * When a friend did something, never finer than a week ("this week", "last week",
 * "3 weeks ago", then the month): we don't show other people's times any closer.
 */
export function weekLabel(iso: string, today: Date = new Date()): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const then = Date.UTC(y, m - 1, d);
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const weeks = Math.floor((now - then) / (7 * 86_400_000));
  if (weeks <= 0) return 'this week';
  if (weeks === 1) return 'last week';
  if (weeks < 5) return `${weeks} weeks ago`;
  return `in ${LONG[m - 1]}`;
}
