// Pinky+ billing: keeps private.plus.active_until equal to what RevenueCat says about the
// "plus" entitlement. Two callers, one rule: we never trust what the caller says about a
// subscription; we ask RevenueCat's REST API with the secret key and write its answer.
//
//   1. RevenueCat's webhook (purchase, renewal, cancellation, expiry, refund, transfer...).
//      It sends the Authorization header set in the RevenueCat dashboard, which must equal the
//      secret REVENUECAT_WEBHOOK_AUTH. Every Pinky user id in the event (app_user_id,
//      original_app_user_id, aliases, transferred_from/to) is re-read from RevenueCat, so the
//      order events arrive in doesn't matter and a transfer moves access both ways.
//   2. The app, right after a purchase or restore ({ "action": "sync" } with your own access
//      token), so Pinky+ turns on without waiting for the webhook. It can only sync yourself.
//
// The app logs in to RevenueCat with the Supabase user id (app/src/data/billing.ts), so
// RevenueCat app user ids are our uuids; anonymous RevenueCat ids are ignored.
//
// Secrets: REVENUECAT_SECRET_KEY (a v1 secret key, sk_...), REVENUECAT_WEBHOOK_AUTH (any long
// random string, also pasted into the webhook's Authorization header in RevenueCat), optional
// REVENUECAT_ENTITLEMENT (default "plus"). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY come with
// every edge function. Deploy with verify_jwt off: the webhook has no Supabase token; the app
// path checks the token itself.
// Import-free like `assistant` and `account`.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

/** Constant-time string compare, so the webhook secret can't be guessed by timing. */
function same(a: string, b: string) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

type Entitlement = { expires_date: string | null; grace_period_expires_date?: string | null };

/** What RevenueCat says about this person's Pinky+ right now. */
export function entitlementState(ent: Entitlement | undefined, now = Date.now()): { until: string | null; lifetime: boolean } {
  if (!ent) return { until: null, lifetime: false };
  if (ent.expires_date === null) return { until: null, lifetime: true };
  const ends = [ent.expires_date, ent.grace_period_expires_date].filter((d): d is string => !!d).map((d) => Date.parse(d)).filter(Number.isFinite);
  const end = Math.max(...ends);
  // Expired: store the past date anyway; plus_take compares with now().
  return Number.isFinite(end) ? { until: new Date(end).toISOString(), lifetime: false } : { until: null, lifetime: false };
}

/** The Pinky user ids an event touches. */
export function userIds(event: Record<string, unknown>): string[] {
  const ids = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === "string" && UUID.test(v)) ids.add(v.toLowerCase());
    if (Array.isArray(v)) v.forEach(add);
  };
  add(event.app_user_id);
  add(event.original_app_user_id);
  add(event.aliases);
  add(event.transferred_from);
  add(event.transferred_to);
  return [...ids];
}

async function sync(userId: string) {
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const rc = Deno.env.get("REVENUECAT_SECRET_KEY")!;
  const entitlement = Deno.env.get("REVENUECAT_ENTITLEMENT") ?? "plus";

  const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
    headers: { Authorization: `Bearer ${rc}`, "Content-Type": "application/json" },
  });
  if (!res.ok) throw new Error(`revenuecat: ${res.status}`);
  const body = (await res.json()) as { subscriber?: { entitlements?: Record<string, Entitlement> } };
  const state = entitlementState(body.subscriber?.entitlements?.[entitlement]);

  const admin: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_")) admin.Authorization = `Bearer ${key}`;
  const rpc = await fetch(`${url}/rest/v1/rpc/plus_set_from_store`, {
    method: "POST",
    headers: admin,
    body: JSON.stringify({ p_user: userId, p_until: state.until, p_lifetime: state.lifetime }),
  });
  // A webhook for someone who has since deleted their account: nothing to keep.
  if (rpc.status === 409) return;
  if (!rpc.ok) throw new Error(`plus_set_from_store: ${rpc.status} ${(await rpc.text()).slice(0, 200)}`);
}

if (import.meta.main) {
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    if (req.method !== "POST") return json({ error: "POST only" }, 405);
    if (!Deno.env.get("REVENUECAT_SECRET_KEY")) return json({ error: "not_configured" }, 503);

    const auth = req.headers.get("authorization") ?? "";
    const body = (await req.json().catch(() => ({}))) as { event?: Record<string, unknown>; action?: string };

    try {
      // 1. RevenueCat's webhook.
      if (body.event) {
        const secret = Deno.env.get("REVENUECAT_WEBHOOK_AUTH") ?? "";
        if (!secret || !same(auth, secret)) return json({ error: "unauthorized" }, 401);
        const ids = userIds(body.event);
        for (const id of ids) await sync(id);
        console.log(JSON.stringify({ event: "plus_webhook", type: body.event.type, users: ids.length }));
        return json({ ok: true });
      }

      // 2. The app: sync yourself.
      if (body.action !== "sync") return json({ error: "bad_request" }, 400);
      const url = Deno.env.get("SUPABASE_URL")!;
      const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const token = auth.replace(/^Bearer\s+/i, "");
      const me = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
      if (!me.ok) return json({ error: "sign_in" }, 401);
      const user = (await me.json()) as { id?: string };
      if (!user.id) return json({ error: "sign_in" }, 401);
      await sync(user.id);
      return json({ ok: true });
    } catch (e) {
      // A 500 makes RevenueCat retry the webhook later. Logged without anyone's id.
      console.log(JSON.stringify({ event: "plus_billing_error", message: e instanceof Error ? e.message.slice(0, 300) : "unknown" }));
      return json({ error: "failed" }, 500);
    }
  });
}
