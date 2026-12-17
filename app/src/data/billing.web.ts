// The web preview has no App Store: Pinky+ stays the demo flag in data/plus.ts.
// Same exports as billing.ts.
export const STORE_ON = false;

export type PlanId = 'yearly' | 'monthly';
export type StorePlan = { id: PlanId; price: string; perMonth: string | null; trialDays: number };
export type BuyResult = 'bought' | 'cancelled' | 'pending' | 'failed';

export async function identify(_userId: string) {}
export async function forget() {}
export async function plans(): Promise<StorePlan[] | null> {
  return null;
}
export async function buy(_plan: PlanId): Promise<BuyResult> {
  return 'failed';
}
export async function restore(): Promise<boolean> {
  return false;
}
export async function manage() {}
