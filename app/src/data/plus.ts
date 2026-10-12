// Pinky+: the AI tools are paid (Robert, Oct 12, 2026): planning a night in plain words with
// real prices, asking Pinky anything, and the Tonight plan on Home. Everyone gets FREE_PLANS
// to feel it; then the paywall. Everything else in the app is free (docs/DESIGN.md §13).
//
// Live app: the server is the truth. plus_status says whether you're subscribed and how many
// free plans are left; the assistant function takes a free plan (or says "paywall") before it
// runs; "Try 7 days free" starts a one-time trial on the server (plus_start_trial), standing
// in for the App Store introductory offer. What's here is only what the screens show.
// Demo app (mock): a flag on this device.
// TODO(billing): App Store subscriptions (StoreKit via RevenueCat or expo-iap) and restore
// purchases; receipts then set private.plus.active_until through a webhook.
import { useSyncExternalStore } from 'react';

import { supabase } from './live/client';
import { LIVE } from './live/config';
import { storage } from './storage';

/** The AI tools are behind Pinky+ (paywall after the free plans). */
export const PAYWALL_ON = true;
/** Keep in sync with supabase/migrations/*_pinky_plus.sql (3 free tries per account). */
export const FREE_PLANS = 3;
/** Placeholder prices until the App Store products exist. */
export const PRICES = { yearly: '$39.99', yearlyPerMonth: '$3.33', monthly: '$5.99', trialDays: 7 } as const;

const KEY_ACTIVE = 'places.plus';
const KEY_USED = 'places.plusFreeUsed';

type PlusState = { active: boolean; freeLeft: number };

// Live: the last answer from plus_status (until it arrives, assume a new account).
let server: PlusState = { active: false, freeLeft: FREE_PLANS };

function read(): PlusState {
  if (LIVE) return server;
  const used = Number(storage.get(KEY_USED) ?? '0') || 0;
  return { active: storage.get(KEY_ACTIVE) === '1', freeLeft: Math.max(0, FREE_PLANS - used) };
}

let state = read();
const listeners = new Set<() => void>();
const emit = () => {
  state = read();
  listeners.forEach((l) => l());
};

export const plus = {
  get: () => state,
  /** Can a plan run right now (subscribed, or a free one left)? */
  canPlan: () => !PAYWALL_ON || state.active || state.freeLeft > 0,
  /** Count a plan against the free ones (no-op when subscribed). Live: the server counts; this just shows it now. */
  usePlan() {
    if (!PAYWALL_ON || state.active) return;
    if (LIVE) {
      server = { ...server, freeLeft: Math.max(0, server.freeLeft - 1) };
      emit();
      return;
    }
    storage.set(KEY_USED, String(FREE_PLANS - state.freeLeft + 1));
    emit();
  },
  /** Start the 7-day trial. Live: once per account, on the server. Demo: a flag on this device. */
  async startTrial() {
    if (LIVE) {
      await supabase.rpc('plus_start_trial');
      await plus.refresh();
      return;
    }
    storage.set(KEY_ACTIVE, '1');
    emit();
  },
  /** Live: ask the server where you stand (after sign-in, after each plan). */
  async refresh() {
    if (!LIVE) return;
    const { data } = await supabase.rpc('plus_status');
    const row = (data as { active: boolean; free_left: number }[] | null)?.[0];
    if (row) {
      server = { active: row.active, freeLeft: row.free_left };
      emit();
    }
  },
  /** Dev: back to a fresh free user. */
  reset() {
    storage.set(KEY_ACTIVE, '0');
    storage.set(KEY_USED, '0');
    emit();
  },
};

export function usePlus(): PlusState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}
