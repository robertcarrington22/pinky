// Delete your account (App Store Guideline 5.1.1(v)). The app calls this with your own access
// token; nobody can delete anyone else. In order:
//   1. Sign in with Apple: if the app sent a fresh authorization code and the Apple key is set
//      (APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY, optional APPLE_CLIENT_ID), revoke Pinky's
//      access with Apple's REST API, as Apple requires. Without the key the account is still
//      deleted and the app tells the person how to remove Pinky under Settings > Apple ID.
//   2. Your photos and profile pictures in Storage (photos/<you>/, avatars/<you>/).
//   3. delete_user_data: score history, dares, and places only you had.
//   4. The auth user, which cascades to your profile, visits, notes, follows, blocks, Pinky+
//      and what Pinky remembers about you.
// It's import-free like `assistant` (remote imports don't deploy on this project; see
// supabase/functions/assistant/claude.ts). Secrets SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
// come with every edge function.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const BUCKETS = ["photos", "avatars"];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

type User = { id: string; app_metadata?: { provider?: string; providers?: string[] } };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_")) admin.Authorization = `Bearer ${key}`;

  // Who's asking: their own token, checked by Auth.
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const me = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
  if (!me.ok) return json({ error: "sign_in", message: "Sign in again to delete your account." }, 401);
  const user = (await me.json()) as User;
  if (!user.id) return json({ error: "sign_in", message: "Sign in again to delete your account." }, 401);

  const body = (await req.json().catch(() => ({}))) as { action?: string; apple_code?: string };
  if (body.action !== "delete") return json({ error: "bad_request" }, 400);

  const usesApple = (user.app_metadata?.providers ?? [user.app_metadata?.provider]).includes("apple");
  let appleRevoked: boolean | null = null;
  if (usesApple) appleRevoked = body.apple_code ? await revokeApple(body.apple_code).catch(() => false) : false;

  try {
    // 2. Storage. A folder per person; list a page at a time and delete it.
    for (const bucket of BUCKETS) {
      for (let round = 0; round < 50; round++) {
        const list = await fetch(`${url}/storage/v1/object/list/${bucket}`, {
          method: "POST",
          headers: admin,
          body: JSON.stringify({ prefix: user.id, limit: 1000, offset: 0 }),
        });
        if (!list.ok) throw new Error(`list ${bucket}: ${list.status}`);
        const names = ((await list.json()) as { name: string; id: string | null }[]).filter((o) => o.id).map((o) => `${user.id}/${o.name}`);
        if (names.length === 0) break;
        const del = await fetch(`${url}/storage/v1/object/${bucket}`, { method: "DELETE", headers: admin, body: JSON.stringify({ prefixes: names }) });
        if (!del.ok) throw new Error(`delete ${bucket}: ${del.status}`);
      }
    }

    // 3. What doesn't cascade.
    const rpc = await fetch(`${url}/rest/v1/rpc/delete_user_data`, { method: "POST", headers: admin, body: JSON.stringify({ p_user: user.id }) });
    if (!rpc.ok) throw new Error(`delete_user_data: ${rpc.status} ${(await rpc.text()).slice(0, 200)}`);

    // 4. The account itself (cascades to everything keyed on it).
    const gone = await fetch(`${url}/auth/v1/admin/users/${user.id}`, { method: "DELETE", headers: admin });
    if (!gone.ok) throw new Error(`delete user: ${gone.status} ${(await gone.text()).slice(0, 200)}`);
  } catch (e) {
    // Logged without the person's id: the error says which step failed.
    console.log(JSON.stringify({ event: "account_delete_error", message: e instanceof Error ? e.message.slice(0, 300) : "unknown" }));
    return json({ error: "failed", message: "We couldn’t finish deleting your account. Try again in a minute." }, 500);
  }

  console.log(JSON.stringify({ event: "account_deleted", apple: usesApple, apple_revoked: appleRevoked }));
  return json({ deleted: true, apple: usesApple, apple_revoked: appleRevoked });
});

// --- Sign in with Apple: exchange the fresh authorization code, then revoke the refresh token.

async function revokeApple(code: string): Promise<boolean> {
  const team = Deno.env.get("APPLE_TEAM_ID");
  const kid = Deno.env.get("APPLE_KEY_ID");
  const pem = Deno.env.get("APPLE_PRIVATE_KEY");
  const clientId = Deno.env.get("APPLE_CLIENT_ID") ?? "com.robertcarrington.places";
  if (!team || !kid || !pem) return false;
  const secret = await clientSecret(team, kid, pem, clientId);
  const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
  const headers = { "Content-Type": "application/x-www-form-urlencoded" };

  const tok = await fetch("https://appleid.apple.com/auth/token", {
    method: "POST",
    headers,
    body: form({ client_id: clientId, client_secret: secret, code, grant_type: "authorization_code" }),
  });
  if (!tok.ok) return false;
  const t = (await tok.json()) as { refresh_token?: string; access_token?: string };
  const token = t.refresh_token ?? t.access_token;
  if (!token) return false;
  const rev = await fetch("https://appleid.apple.com/auth/revoke", {
    method: "POST",
    headers,
    body: form({ client_id: clientId, client_secret: secret, token, token_type_hint: t.refresh_token ? "refresh_token" : "access_token" }),
  });
  return rev.ok;
}

/** Apple's client secret: an ES256 JWT signed with the Sign in with Apple key (.p8). */
async function clientSecret(team: string, kid: string, pem: string, clientId: string): Promise<string> {
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ alg: "ES256", kid })}.${enc({ iss: team, iat: now, exp: now + 300, aud: "https://appleid.apple.com", sub: clientId })}`;
  // WebCrypto signs ECDSA as raw r||s, which is what JWS ES256 wants.
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned)));
  return `${unsigned}.${b64url(sig)}`;
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
