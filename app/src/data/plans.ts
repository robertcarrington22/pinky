// The votes on a plan with friends, read from the plan's public page data (public_plan, the
// same the link's page reads: names and places, nothing else). The demo plan keeps its own.
import type { Plan } from '@/lib/types';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY;

export type PlanVotes = Map<string, string[]>;

/** Place id -> the names who voted for it; null when it can't be read (offline, not sent yet). */
export async function fetchPlanVotes(plan: Plan): Promise<PlanVotes | null> {
  if (plan.votes) {
    const m: PlanVotes = new Map();
    for (const v of plan.votes) m.set(v.placeId, [...(m.get(v.placeId) ?? []), v.name]);
    return m;
  }
  if (!URL || !KEY) return null;
  const res = await fetch(`${URL}/rest/v1/rpc/public_plan`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_slug: plan.slug }),
  }).catch(() => null);
  if (!res?.ok) return null;
  const data = (await res.json()) as { options: { id: string; votes: { name: string }[] }[] } | null;
  if (!data) return null;
  return new Map(data.options.map((o) => [o.id, o.votes.map((v) => v.name)]));
}
