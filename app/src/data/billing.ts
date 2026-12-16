// App Store subscriptions for Pinky+, through RevenueCat (react-native-purchases).
// The phone buys and restores; the server decides. After a purchase or restore we ask the
// plus-billing edge function to re-read RevenueCat (with the secret key) and write
// private.plus.active_until; RevenueCat's webhook to the same function keeps it current after
// that (renewals, cancellations, refunds). Nothing here can turn Pinky+ on by itself.
//
// RevenueCat setup this expects (docs/APP_STORE.md §14):
//   * entitlement "plus", the current offering with an Annual and a Monthly package
//     (pinky.plus.yearly, pinky.plus.monthly), each with a 7-day free trial intro offer;
//   * the public iOS key (appl_...) in EXPO_PUBLIC_REVENUECAT_IOS_KEY. It's a public key, made
//     to ship in apps; the secret key lives only in the edge function.
// We log in with the Supabase user id, so a subscription follows the account across phones.
// The web preview has its own file (billing.web.ts): no store there.
import { Platform } from 'react-native';
import Purchases, { INTRO_ELIGIBILITY_STATUS, type PurchasesPackage } from 'react-native-purchases';

import { supabase } from './live/client';
import { LIVE } from './live/config';

const KEY = Platform.OS === 'ios' ? (process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? '') : '';

/** Real App Store billing in this build (live backend, iPhone, key set). */
export const STORE_ON = LIVE && KEY.length > 0;

export type PlanId = 'yearly' | 'monthly';
export type StorePlan = {
  id: PlanId;
  /** Localized by StoreKit, e.g. "$39.99" or "39,99 €". */
  price: string;
  /** Yearly only: the per-month price, localized. */
  perMonth: string | null;
  /** Days of free trial this Apple ID can still get on it (0 when none). */
  trialDays: number;
};
export type BuyResult = 'bought' | 'cancelled' | 'pending' | 'failed';

let configured = false;
let packages: Partial<Record<PlanId, PurchasesPackage>> = {};

function configure() {
  if (!STORE_ON || configured) return;
  Purchases.configure({ apiKey: KEY });
  configured = true;
}

/** Tie purchases to this account (after sign-in). */
export async function identify(userId: string) {
  if (!STORE_ON) return;
  configure();
  await Purchases.logIn(userId).catch(() => undefined);
}

/** Back to an anonymous store user (after sign-out), so the next account starts clean. */
export async function forget() {
  if (!STORE_ON || !configured) return;
  await Purchases.logOut().catch(() => undefined);
}

function trialDays(pkg: PurchasesPackage, eligible: boolean): number {
  const intro = pkg.product.introPrice;
  if (!eligible || !intro || intro.price !== 0) return 0;
  const per: Record<string, number> = { DAY: 1, WEEK: 7, MONTH: 30, YEAR: 365 };
  return intro.periodNumberOfUnits * intro.cycles * (per[intro.periodUnit] ?? 0);
}

/** The plans as the App Store sells them to this person, or null when the store can't say. */
export async function plans(): Promise<StorePlan[] | null> {
  if (!STORE_ON) return null;
  configure();
  try {
    const current = (await Purchases.getOfferings()).current;
    if (!current?.annual || !current.monthly) return null;
    packages = { yearly: current.annual, monthly: current.monthly };
    const ids = [current.annual.product.identifier, current.monthly.product.identifier];
    const eligibility = await Purchases.checkTrialOrIntroductoryPriceEligibility(ids).catch(() => ({}) as Record<string, { status: INTRO_ELIGIBILITY_STATUS }>);
    const eligible = (pkg: PurchasesPackage) => eligibility[pkg.product.identifier]?.status === INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE;
    return [
      { id: 'yearly', price: current.annual.product.priceString, perMonth: current.annual.product.pricePerMonthString, trialDays: trialDays(current.annual, eligible(current.annual)) },
      { id: 'monthly', price: current.monthly.product.priceString, perMonth: null, trialDays: trialDays(current.monthly, eligible(current.monthly)) },
    ];
  } catch {
    return null;
  }
}

/** Ask the server to re-read RevenueCat for you. */
async function sync() {
  await supabase.functions.invoke('plus-billing', { body: { action: 'sync' } }).catch(() => undefined);
}

/** Buy a plan with the App Store sheet. */
export async function buy(plan: PlanId): Promise<BuyResult> {
  if (!STORE_ON) return 'failed';
  const pkg = packages[plan] ?? (await plans(), packages[plan]);
  if (!pkg) return 'failed';
  try {
    await Purchases.purchasePackage(pkg);
  } catch (e) {
    const err = e as { userCancelled?: boolean; code?: string };
    if (err.userCancelled) return 'cancelled';
    // Ask to Buy, or a payment that needs approval: the webhook turns it on later.
    if (err.code === Purchases.PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) return 'pending';
    return 'failed';
  }
  await sync();
  return 'bought';
}

/** Restore App Store purchases onto this account. True when the store has an active Pinky+. */
export async function restore(): Promise<boolean> {
  if (!STORE_ON) return false;
  configure();
  try {
    const info = await Purchases.restorePurchases();
    await sync();
    return Object.keys(info.entitlements.active).length > 0;
  } catch {
    return false;
  }
}

/** Apple's Manage Subscriptions sheet. */
export async function manage() {
  if (!STORE_ON) return;
  configure();
  await Purchases.showManageSubscriptions().catch(() => undefined);
}
