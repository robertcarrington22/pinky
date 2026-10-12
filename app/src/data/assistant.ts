// Client for Ask Pinky (supabase/functions/assistant), a Pinky+ feature. The server reads the
// ask into parts, reads your taste and your friends' maps, checks the web for reviews, hours,
// booking and real menu prices, and answers with a few picks. Every fact a pick card shows
// (your visit, which friends went and what they scored, the walk) comes from the database,
// and the server checks the model's words against it. It needs you signed in (your session
// goes with the request) and checks Pinky+ itself: subscribed, a free plan left, or "paywall".
import type { Snapshot } from '@/lib/snapshot';
import type { Category } from '@/lib/types';

import { supabase } from './live/client';
import { LIVE } from './live/config';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY;

export type Fit = 'under' | 'around' | 'over' | 'unknown';
/** A friend who went, from the database: their score and the note they chose to share. */
export type FriendScore = { id: string; name: string; score: number; note: string | null };
export type Pick = {
  name: string;
  /** In a plan with an order: "7:30 · dinner". */
  slot?: string;
  why: string;
  /** An anchor in your own map: "Like Lilia (your 9.4), but quieter". */
  like?: string;
  /** The room and the feel: "candlelit · counter seats · loud". */
  vibe?: string;
  /** From the web only: "Google 4.6 (2,100) · Infatuation 8.4". */
  reviews?: string;
  review_note?: string;
  /** From the web only: "Open till 11 tonight". */
  hours?: string;
  /** From the web only: "Walk-in only; line by 7". */
  booking?: string;
  source: 'yours' | 'list' | 'friend' | 'new';
  poi_id: string | null;
  lat: number;
  lng: number;
  category: Category;
  /** All-in per person (tax and tip), in dollars. */
  cost_pp?: number | null;
  cost_note?: string;
  fit?: Fit;
  // Filled in by the server from the database and arithmetic, never by the model.
  place_id?: string | null;
  yours?: { status: 'been' | 'want'; score: number | null } | null;
  friends?: FriendScore[];
  distance_m?: number;
  walk_min?: number;
  /** "you" when your phone shared where you are; otherwise measured from the map. */
  distance_from?: 'you' | 'map';
};
/** The request in parts, as the assistant read it. */
export type Understood = {
  what: string | null;
  where: string | null;
  budget_pp: number | null;
  order: string | null;
  party: number | null;
  when: string | null;
  occasion?: string | null;
  with?: string[];
};
export type AskTurn = { role: 'user' | 'assistant'; text: string };
export type AskAnswer = {
  /** One line on what it sees in your taste. */
  taste_read: string;
  reply: string;
  picks: Pick[];
  understood: Understood | null;
  /** Next asks you might tap: "Somewhere quieter". */
  follow_ups: string[];
  /** What it will keep in mind next time, new this answer ("vegetarian"). */
  remembered: string[];
  sample?: boolean;
};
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
    const body = (await res.json()) as Partial<AskAnswer> & { error?: string; message?: string };
    if (body.error === 'not_configured' && __DEV__) return { ok: true, ...sampleAnswer(question) };
    if (body.error === 'paywall') return { ok: false, message: body.message ?? 'Your free plans are used.', paywall: true };
    if (body.error === 'sign_in') return { ok: false, message: 'AI search needs an account. It’s in the live app.' };
    if (!res.ok || body.error) {
      return { ok: false, message: body.message ?? 'Something went wrong. Try again.', notConfigured: body.error === 'not_configured' };
    }
    return {
      ok: true,
      taste_read: body.taste_read ?? '',
      reply: body.reply ?? '',
      picks: body.picks ?? [],
      understood: body.understood ?? null,
      follow_ups: body.follow_ups ?? [],
      remembered: body.remembered ?? [],
    };
  } catch {
    return { ok: false, message: 'Can’t reach the assistant right now. Check your connection.' };
  }
}

/**
 * What Pinky keeps in mind about you ("vegetarian", "hates long waits"): only what you told
 * it, never places or where you were. You can see every line and forget any of them.
 */
export const aiMemory = {
  async list(): Promise<string[]> {
    if (!LIVE) return [];
    const { data } = await supabase.rpc('my_ai_memory');
    return ((data ?? []) as { fact: string }[]).map((r) => r.fact);
  },
  /** One line, or everything when no line is given. */
  async forget(fact?: string): Promise<void> {
    if (!LIVE) return;
    await supabase.rpc('forget_ai_memory', { p_fact: fact ?? null });
  },
};

/**
 * Dev builds only, while the server has no Anthropic key: a fixed answer so the design can
 * be reviewed. Marked as a sample in the UI. Places and friends' scores are from the demo map;
 * ratings, hours, booking and prices are placeholders, not looked up.
 */
function sampleAnswer(question: string): AskAnswer {
  const picks: Pick[] = [
    {
      name: 'Via Carota',
      slot: '7:00 · dinner',
      why: 'On your list for months, and Priya’s 10. Go early: no reservations.',
      like: 'Like Lilia (your 10), but a tighter room',
      vibe: 'candlelit · loud · tiny tables',
      reviews: 'Google 4.6 (3,400) · NYT Critic’s Pick',
      review_note: 'The cacio e pepe and the insalata verde, every time',
      hours: 'Open till 11 tonight',
      booking: 'Walk-in only; put your name down by 6:30',
      source: 'list',
      poi_id: null,
      lat: 40.7334,
      lng: -74.0035,
      category: 'food',
      cost_pp: 68,
      cost_note: 'pasta ~$28, two glasses ~$24, tax and tip in',
      fit: 'under',
      yours: { status: 'want', score: null },
      friends: [{ id: 'priya', name: 'Priya', score: 10, note: 'Sit at the bar if you can.' }],
      distance_m: 190,
      walk_min: 2,
      distance_from: 'you',
    },
    {
      name: 'Bar Pisellino',
      slot: '9:00 · amaro',
      why: 'Across the street, standing room, the same owners. Reviewers say get the spritz.',
      like: 'Like Attaboy (your 9), but brighter',
      vibe: 'standing room · marble bar · Italian',
      reviews: 'Google 4.5 (900)',
      review_note: 'Packed after 9; worth the squeeze',
      hours: 'Open till midnight',
      booking: 'Walk-in',
      source: 'new',
      poi_id: null,
      lat: 40.7337,
      lng: -74.0031,
      category: 'bar',
      cost_pp: 26,
      cost_note: 'one spritz ~$18, tax and tip in',
      fit: 'unknown',
      yours: null,
      friends: [],
      distance_m: 230,
      walk_min: 3,
      distance_from: 'you',
    },
    {
      name: 'Employees Only',
      slot: '10:30 · nightcap',
      why: 'Priya’s 9, five minutes west. Late, loud, a proper cocktail.',
      like: '',
      vibe: 'speakeasy · bartenders in whites · late',
      reviews: 'Google 4.4 (2,700)',
      review_note: 'Line on weekends; quicker before 11',
      hours: 'Open till 4 am',
      booking: 'Walk-in; small tables by booking',
      source: 'friend',
      poi_id: null,
      lat: 40.7335,
      lng: -74.0062,
      category: 'bar',
      cost_pp: 31,
      cost_note: 'one cocktail ~$22, tax and tip in',
      fit: 'unknown',
      yours: null,
      friends: [{ id: 'priya', name: 'Priya', score: 9, note: null }],
      distance_m: 410,
      walk_min: 5,
      distance_from: 'you',
    },
  ];
  return {
    sample: true,
    taste_read: 'You go for loud little rooms, handmade pasta and a real cocktail after.',
    reply: 'Dinner at Via Carota while the wait is short, then amaro across the street. Priya’s favorites, all three within five minutes’ walk.',
    understood: { what: 'Date night', where: 'West Village', budget_pp: 75, order: null, party: 2, when: 'Tonight', occasion: 'date', with: [] },
    picks: question.trim() ? picks : [],
    follow_ups: ['Somewhere quieter', 'Make it cheaper', 'Add a late show'],
    remembered: ['no cilantro'],
  };
}
