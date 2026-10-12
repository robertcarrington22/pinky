// "Refer a friend" from a place card: reads like a text from you (Robert picked this
// wording, Oct 12, 2026). Your score only when you have one; the address when known.
//
//   You'd love Lilia in Williamsburg. I gave it a 9.4.
//   567 Union Ave
//
//   From my map on Pinky (@jesspark)
import { formatScore } from './score.ts';

/** "Invite a friend" (Friends and first run). Say "compare places", never "lay your map" (Robert, Oct 12, 2026). */
export const INVITE_TEXT = 'I keep my New York on Pinky: every spot I’ve been and what I thought. Come compare places with me.';

export function referText(p: { name: string; hood?: string | null; score: number | null; address?: string | null; handle?: string | null }): string {
  const where = p.hood ? ` in ${p.hood}` : '';
  const first = p.score !== null ? `You'd love ${p.name}${where}. I gave it a ${formatScore(p.score)}.` : `You'd love ${p.name}${where}.`;
  const lines = [first];
  if (p.address?.trim()) lines.push(p.address.trim());
  lines.push('', p.handle ? `From my map on Pinky (@${p.handle})` : 'From my map on Pinky');
  return lines.join('\n');
}

/**
 * "Send the plan" from Ask Pinky: the picks in order, like a text from you.
 *
 *   Here's the plan:
 *   7:30 · dinner: Lilia, Williamsburg
 *   9:30 · drinks: Maison Premiere, Williamsburg
 *
 *   Planned on Pinky (@jesspark)
 */
export function planText(p: { picks: { name: string; slot?: string; hood?: string | null }[]; handle?: string | null }): string {
  const lines = p.picks.map((k) => `${k.slot?.trim() ? `${k.slot.trim()}: ` : ''}${k.name}${k.hood ? `, ${k.hood}` : ''}`);
  const head = p.picks.some((k) => k.slot?.trim()) ? 'Here’s the plan:' : p.picks.length === 1 ? 'Let’s go here:' : 'A few ideas:';
  return [head, ...lines, '', p.handle ? `Planned on Pinky (@${p.handle})` : 'Planned on Pinky'].join('\n');
}
