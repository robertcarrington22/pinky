// Client for the pocket assistant (supabase/functions/assistant), a Pinky+ feature: the
// server reads the request into parts, checks real menu prices on the web, and gives each
// pick an all-in cost per person. It needs you signed in (your session goes with the
// request) and checks Pinky+ itself: subscribed, a free plan left, or "paywall".
import type { Snapshot } from '@/lib/snapshot';
import type { Category } from '@/lib/types';

import { supabase } from './live/client';
import { LIVE } from './live/config';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY;

export type Fit = 'under' | 'around' | 'over' | 'unknown';
export type Pick = {
  name: string;
  why: string;
  source: 'yours' | 'list' | 'friend' | 'new';
  poi_id: string | null;
  lat: number;
  lng: number;
  category: Category;
  /** All-in per person (tax and tip), in dollars; Places+ only. */
  cost_pp?: number | null;
  cost_note?: string;
  fit?: Fit;
};
/** The request in parts, as the assistant read it. */
export type Understood = {
  what: string | null;
  where: string | null;
  budget_pp: number | null;
  order: string | null;
  party: number | null;
  when: string | null;
};
export type AskTurn = { role: 'user' | 'assistant'; text: string };
export type AskAnswer = { reply: string; picks: Pick[]; understood: Understood | null; sample?: boolean };
export type AskResult = ({ ok: true } & AskAnswer) | { ok: false; message: string; notConfigured?: boolean; paywall?: boolean };

export async function askPlaces(question: string, snapshot: Snapshot, history: AskTurn[]): Promise<AskResult> {
  if (!URL || !KEY) return { ok: false, message: 'Ask needs the Pinky server, which this build isn’t connected to.' };
  try {
    // Your session, so the server knows whose plans these are. The demo app has none.
    const token = LIVE ? (await supabase.auth.getSession()).data.session?.access_token : undefined;
    const res = await fetch(`${URL}/functions/v1/assistant`, {
      method: 'POST',
      headers: { apikey: KEY, Authorization: `Bearer ${token ?? KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, snapshot, history }),
    });
    const body = (await res.json()) as { reply?: string; picks?: Pick[]; understood?: Understood; error?: string; message?: string };
    if (body.error === 'not_configured' && __DEV__) return { ok: true, ...sampleAnswer(question) };
    if (body.error === 'paywall') return { ok: false, message: body.message ?? 'Your free plans are used.', paywall: true };
    if (body.error === 'sign_in') return { ok: false, message: 'AI search needs an account. It’s in the live app.' };
    if (!res.ok || body.error) {
      return { ok: false, message: body.message ?? 'Something went wrong. Try again.', notConfigured: body.error === 'not_configured' };
    }
    return { ok: true, reply: body.reply ?? '', picks: body.picks ?? [], understood: body.understood ?? null };
  } catch {
    return { ok: false, message: 'Can’t reach the assistant right now. Check your connection.' };
  }
}

/**
 * Dev builds only, while the server has no Anthropic key: a fixed answer so the design can
 * be reviewed. Marked as a sample in the UI; its prices are placeholders, not real menus.
 */
function sampleAnswer(question: string): AskAnswer {
  return {
    sample: true,
    reply: 'Two that fit: one from your list that Priya gave a 10, and a bar for an aperitivo first.',
    understood: { what: 'Italian', where: 'West Village', budget_pp: 75, order: '2 drinks + an entrée', party: null, when: null },
    picks: [
      {
        name: 'Via Carota',
        why: 'On your list, and Priya’s 10. Go early; no reservations.',
        source: 'list',
        poi_id: null,
        lat: 40.7334,
        lng: -74.0035,
        category: 'food',
        cost_pp: 68,
        cost_note: 'Sample price, not a real menu',
        fit: 'under',
      },
      {
        name: 'Dante',
        why: 'Negronis before dinner, a short walk from Via Carota.',
        source: 'new',
        poi_id: null,
        lat: 40.7307,
        lng: -74.0023,
        category: 'bar',
        cost_pp: 79,
        cost_note: 'Sample price, not a real menu',
        fit: 'around',
      },
    ].slice(0, question.trim() ? 2 : 0) as Pick[],
  };
}
