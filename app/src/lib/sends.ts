// Send a place to a friend (proposal 6, Oct 20, 2026): it lands on their Home with your note;
// "Add to your list" puts it there; when they go and score it, you see their score. The server
// is `send_place` / `respond_send` / `my_sends` (supabase/migrations/*_sends.sql); this is the
// same bookkeeping for the phone and the demo. Pure, so it's tested.
import type { Send } from './types.ts';

/** Notes are short, like the server's (140). */
export const NOTE_MAX = 140;

/** Sends still waiting on you, newest first. */
export function sentToYou(sends: Send[]): Send[] {
  return sends.filter((x) => !x.fromMe && x.status === 'open');
}

/** Places you sent that a friend went to and scored, newest first. */
export function theyWent(sends: Send[], limit = 2): Send[] {
  return sends.filter((x) => x.fromMe && x.status === 'completed' && x.score !== null).slice(0, limit);
}

/** Sending the same place to the same friend again only changes the note (one open send each). */
export function addSend(sends: Send[], next: Send): Send[] {
  const i = sends.findIndex((x) => x.fromMe && x.other.id === next.other.id && x.placeId === next.placeId && (x.status === 'open' || x.status === 'accepted'));
  if (i === -1) return [next, ...sends];
  const copy = sends.slice();
  copy[i] = { ...copy[i], message: next.message };
  return copy;
}

/** Your answer: "Add to your list" (accepted) or "Not for me" (declined). Only open ones. */
export function answerSend(sends: Send[], id: string, yes: boolean): Send[] {
  return sends.map((x) => (x.id === id && !x.fromMe && x.status === 'open' ? { ...x, status: yes ? 'accepted' : 'declined' } : x));
}

/** You scored a place someone sent you: it's done (never by a Just me visit, as on the server). */
export function completeSends(sends: Send[], placeId: string, onlyMe: boolean): Send[] {
  if (onlyMe || !sends.some((x) => !x.fromMe && x.placeId === placeId && (x.status === 'open' || x.status === 'accepted'))) return sends;
  return sends.map((x) => (!x.fromMe && x.placeId === placeId && (x.status === 'open' || x.status === 'accepted') ? { ...x, status: 'completed' } : x));
}

/** Who you've already sent this place to (open or on their list), for the card. */
export function sentTo(sends: Send[], placeId: string): Send[] {
  return sends.filter((x) => x.fromMe && x.placeId === placeId && x.status !== 'declined');
}

/** "Mo and Dani" / "Mo, Dani and Sam". */
export function names(list: string[]): string {
  if (list.length <= 1) return list[0] ?? '';
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

/** The note, trimmed and short; empty is none. */
export function cleanNote(note: string | null | undefined): string | null {
  const t = (note ?? '').trim().slice(0, NOTE_MAX);
  return t || null;
}
