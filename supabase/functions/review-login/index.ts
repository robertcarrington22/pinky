// The App Review sign-in. Pinky signs in with a 6-digit code sent by email, and Apple's reviewer
// can't read that inbox. So one listed account (private.review_login: an email and the sha256
// of a fixed code, set by Robert; the code goes in App Store Connect's review notes) can sign
// in with that code instead. Everyone else gets "no" and signs in as usual.
//
// The app calls this only after the normal code check failed (data/live/session.ts). On a match
// it asks Auth for a one-time sign-in token for that email (generate_link sends no email) and
// returns its hash, which the app redeems with verifyOtp like any emailed code.
// review_login_check answers no at once for any other email, and stops answering for the review
// email after 10 failures on it in an hour (docs/SECURITY.md S-12).
// Called without a user token (the person isn't signed in yet), so deploy with verify_jwt off.
// Import-free like `assistant` and `account`.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const body = (await req.json().catch(() => ({}))) as { email?: unknown; code?: unknown };
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!email || !/^\d{6}$/.test(code)) return json({ ok: false });

  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_")) headers.Authorization = `Bearer ${key}`;

  const check = await fetch(`${url}/rest/v1/rpc/review_login_check`, { method: "POST", headers, body: JSON.stringify({ p_email: email, p_code: code }) });
  if (!check.ok || (await check.json()) !== true) return json({ ok: false });

  const link = await fetch(`${url}/auth/v1/admin/generate_link`, { method: "POST", headers, body: JSON.stringify({ type: "magiclink", email }) });
  if (!link.ok) {
    console.log(JSON.stringify({ event: "review_login_error", status: link.status }));
    return json({ ok: false });
  }
  const l = (await link.json()) as { hashed_token?: string; properties?: { hashed_token?: string } };
  const tokenHash = l.hashed_token ?? l.properties?.hashed_token;
  if (!tokenHash) return json({ ok: false });
  console.log(JSON.stringify({ event: "review_login" }));
  return json({ ok: true, token_hash: tokenHash });
});
