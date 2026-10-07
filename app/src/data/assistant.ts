// Client for the pocket assistant (supabase/functions/assistant).
import type { Snapshot } from '@/lib/snapshot';
import type { Category } from '@/lib/types';

import { storage } from './storage';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY;

export type Pick = {
  name: string;
  why: string;
  source: 'yours' | 'list' | 'friend' | 'new';
  poi_id: string | null;
  lat: number;
  lng: number;
  category: Category;
};
export type AskTurn = { role: 'user' | 'assistant'; text: string };
export type AskResult = { ok: true; reply: string; picks: Pick[] } | { ok: false; message: string; notConfigured?: boolean };

// A stable, anonymous id per install, so the server can rate-limit fairly.
function clientId(): string {
  let id = storage.get('places.clientId');
  if (!id) {
    id = `c_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    storage.set('places.clientId', id);
  }
  return id;
}

export async function askPlaces(question: string, snapshot: Snapshot, history: AskTurn[]): Promise<AskResult> {
  if (!URL || !KEY) return { ok: false, message: 'Ask needs the Places server, which this build isn’t connected to.' };
  try {
    const res = await fetch(`${URL}/functions/v1/assistant`, {
      method: 'POST',
      headers: { apikey: KEY, 'Content-Type': 'application/json', 'x-client-id': clientId() },
      body: JSON.stringify({ question, snapshot, history }),
    });
    const body = (await res.json()) as { reply?: string; picks?: Pick[]; error?: string; message?: string };
    if (!res.ok || body.error) {
      return { ok: false, message: body.message ?? 'Something went wrong. Try again.', notConfigured: body.error === 'not_configured' };
    }
    return { ok: true, reply: body.reply ?? '', picks: body.picks ?? [] };
  } catch {
    return { ok: false, message: 'Can’t reach the assistant right now. Check your connection.' };
  }
}
