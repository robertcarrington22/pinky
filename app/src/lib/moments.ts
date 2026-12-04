// Places from your camera roll (proposal 2, Oct 21, 2026): your recent photos, grouped into
// moments (one day, one spot), become "Looks like you were at Lilia on Saturday. Add it?"
// Spots you photograph on many days (home, the office) are left out, and only a food, drink
// or night-out place close to where the photos were taken is suggested. The phone does all of
// this; nothing about your photos is saved, only the places you choose to add. Pure, tested.
import { distanceM } from './geo.ts';
import type { Category, LatLng } from './types.ts';

/** A photo with where and when it was taken. */
export type Shot = { id: string; at: number; coord: LatLng };
/** Photos from one day within a short walk of each other. */
export type Moment = { key: string; day: string; at: number; coord: LatLng; shots: string[] };

/** Photos this close on the same day are one moment. */
export const MOMENT_M = 60;
/** A spot with photos on this many different days is home or work, not an outing. */
export const ROUTINE_DAYS = 4;
/** How close the place has to be to where the photos were taken. */
export const MATCH_M = 45;
/** The kinds of places people photograph on an outing. */
export const OUTING: Category[] = ['food', 'coffee', 'bar', 'music'];

/** "2026-10-18" in the city's time. */
export function dayIn(at: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
}

/** A stable key for a moment's spot and day: "Not here" remembers it. */
export const momentKey = (day: string, c: LatLng) => `${day}@${c.latitude.toFixed(3)},${c.longitude.toFixed(3)}`;

/** Group shots into moments, newest first. */
export function toMoments(shots: Shot[], timeZone: string): Moment[] {
  const out: (Moment & { sumLat: number; sumLng: number })[] = [];
  for (const s of [...shots].sort((a, b) => b.at - a.at)) {
    const day = dayIn(s.at, timeZone);
    const m = out.find((o) => o.day === day && distanceM(o.coord, s.coord) <= MOMENT_M);
    if (m) {
      m.shots.push(s.id);
      m.sumLat += s.coord.latitude;
      m.sumLng += s.coord.longitude;
      m.coord = { latitude: m.sumLat / m.shots.length, longitude: m.sumLng / m.shots.length };
    } else {
      out.push({ key: '', day, at: s.at, coord: s.coord, shots: [s.id], sumLat: s.coord.latitude, sumLng: s.coord.longitude });
    }
  }
  return out.map(({ sumLat: _a, sumLng: _b, ...m }) => ({ ...m, key: momentKey(m.day, m.coord) }));
}

/** Drop moments at spots you photograph on ROUTINE_DAYS or more different days. */
export function withoutRoutine(moments: Moment[]): Moment[] {
  return moments.filter((m) => {
    const days = new Set(moments.filter((o) => distanceM(o.coord, m.coord) <= MOMENT_M * 2).map((o) => o.day));
    return days.size < ROUTINE_DAYS;
  });
}

/** The nearest outing place within MATCH_M of the photos, if any. */
export function pickPlace<P extends { category: Category; distanceM: number }>(pois: P[]): P | null {
  return pois.filter((p) => OUTING.includes(p.category) && p.distanceM <= MATCH_M).sort((a, b) => a.distanceM - b.distanceM)[0] ?? null;
}

/** "Saturday", or "Oct 4" when it's more than a week back. */
export function momentDay(day: string, today: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const t = new Date(`${today}T12:00:00Z`);
  const ago = Math.round((t.getTime() - d.getTime()) / 86_400_000);
  if (ago <= 0) return 'today';
  if (ago === 1) return 'yesterday';
  if (ago < 7) return d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
