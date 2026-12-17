// Pinky+: the AI tools are paid (Robert, Oct 12, 2026): planning a night in plain words with
// real prices, asking Pinky anything, and the Tonight plan on Home. Everyone gets FREE_PLANS
// to feel it; then the paywall. Everything else in the app is free (docs/DESIGN.md §13).
//
// Live app: the server is the truth. plus_status says whether you're subscribed and how many
// free plans are left; the assistant function takes a free plan (or says "paywall") before it
// runs. You subscribe with the App Store through RevenueCat (data/billing.ts); the 7-day trial
// is the App Store introductory offer. RevenueCat's answer reaches private.plus.active_until
// only through the plus-billing edge function. What's here is only what the screens show.
// Demo app (mock, and the web preview): a flag on this device.
import { useSyncExternalStore } from 'react';

import * as billing from './billing';
import { supabase } from './live/client';
import { LIVE } from './live/config';
import { storage } from './storage';

/**
 * Pinky+ is in this build at all. v1 on the App Store ships without it (Robert, Oct 12, 2026):
 * the production profile sets EXPO_PUBLIC_PLUS=0 until App Store subscriptions are wired, so
 * Ask Pinky, the paywall, Home's Pinky+ card and "Plan it" don't appear. Dev and preview keep it.
 */
export const PLUS_ON = process.env.EXPO_PUBLIC_PLUS !== '0' && (!LIVE || billing.STORE_ON);
/** The AI tools are behind Pinky+ (paywall after the free plans). */
export const PAYWALL_ON = true;
/** Keep in sync with supabase/migrations/*_pinky_plus.sql (3 free tries per account). */
export const FREE_PLANS = 3;
/** The demo's prices, and the paywall's until StoreKit answers (billing.plans() has the real, localized ones). */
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
  /**
   * Subscribe (with the App Store's free trial when this Apple ID can still get it).
   * Live: the App Store sheet, then the server re-reads RevenueCat. Demo: a flag on this device.
   */
  async subscribe(plan: billing.PlanId): Promise<billing.BuyResult> {
    if (LIVE) {
      const result = await billing.buy(plan);
      await plus.refresh();
      // Bought, but the server hasn't seen it yet (a slow webhook): say so rather than pretend.
      return result === 'bought' && !state.active ? 'pending' : result;
    }
    storage.set(KEY_ACTIVE, '1');
    emit();
    return 'bought';
  },
  /** After sign-in: tie App Store purchases to this account, then ask where you stand. */
  async signIn(userId: string) {
    await billing.identify(userId);
    await plus.refresh();
  },
  /** After sign-out: forget this account's store user and state. */
  async signOut() {
    server = { active: false, freeLeft: FREE_PLANS };
    emit();
    await billing.forget();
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
  /** Restore purchases: the App Store's transactions onto this account, then ask the server. */
  async restore(): Promise<boolean> {
    if (LIVE) await billing.restore();
    await plus.refresh();
    return state.active;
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
