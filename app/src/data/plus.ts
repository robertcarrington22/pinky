// Places+: the paid planning search ("Italian in the West Village, $75 a person for two
// drinks and an entrée"). Everyone gets a few free plans to feel it; then the paywall.
//
// Mock mode today: the subscription is a flag on this device, and "Start free trial"
// just turns it on. TODO(billing): App Store subscriptions (StoreKit via RevenueCat or
// expo-iap), restore purchases, and a server-side entitlement check in the assistant
// function, which currently trusts the app's `plus` flag.
import { useSyncExternalStore } from 'react';

import { storage } from './storage';

/** Off for now: the AI search is open to everyone. Flip to put it behind Places+ (paywall, free plans). */
export const PAYWALL_ON = false;
export const FREE_PLANS = 3;
/** Placeholder prices until the App Store products exist. */
export const PRICES = { yearly: '$39.99', yearlyPerMonth: '$3.33', monthly: '$5.99', trialDays: 7 } as const;

const KEY_ACTIVE = 'places.plus';
const KEY_USED = 'places.plusFreeUsed';

type PlusState = { active: boolean; freeLeft: number };

function read(): PlusState {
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
  /** Count a plan against the free ones (no-op when subscribed). */
  usePlan() {
    if (!PAYWALL_ON || state.active) return;
    storage.set(KEY_USED, String(FREE_PLANS - state.freeLeft + 1));
    emit();
  },
  /** Mock purchase: turns Places+ on for this device. */
  startTrial() {
    storage.set(KEY_ACTIVE, '1');
    emit();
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
