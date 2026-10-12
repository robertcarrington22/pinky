// Ask Pinky: the planning brain behind AI search (Pinky+). Not a restaurant search engine:
// it reads your taste from your own scores and notes, weighs your friends' scores by how
// closely their taste tracks yours, plans with a friend from both maps, checks the web for
// reviews, hours, booking, prices, what's on and the forecast, remembers what you tell it
// about yourself, and answers with a few picks the app puts on the map (Robert, Oct 12, 2026).
//
// This file is the door: sign-in, Pinky+, the database as the planner's sources, memory.
// The brain is planner.ts (shared with the eval); the claim checks are ground.ts.
//
// What goes in:
//   - From the app: a compact snapshot of your map (your places with score, kind and latest
//     note; your list), where the map is looking, and where you are when your phone shares it
//     (rounded to ~100 m, used for this answer only, never stored or logged).
//   - From the database (service role, your account only, under the app's own rules): your
//     friends with taste match, their best places near you with who went, each score and any
//     note they shared; one friend's whole map on request; the neighborhoods at the edges of
//     your map; what you've told Pinky before (ai_memory, which you can see and clear).
// What comes out: a read of your taste, a short reply, 2-5 picks (each with your visit, every
// friend who went and their score, distance and walk, filled in from the database), a few
// follow-up asks, and anything new it will remember.
//
// Pinky+ is enforced here. Callers must be signed in (their access token in Authorization).
// Before any model call, plus_take answers 'plus' (subscribed or in trial), 'free' (one of
// the 3 free tries, now used) or 'paywall' (402). A free try that fails on our side is handed
// back (plus_refund).
//
// Token budget (docs/DESIGN.md §17): tools + system, then your map, then taste/memory/friends
// are separate cache entries, so every tool step and follow-ups within five minutes re-read
// them at the cache rate. Usage, web lookups and grounding fixes are logged per question
// (never the question or the location).
//
// Secrets: ANTHROPIC_API_KEY (set with `supabase secrets set`), plus the
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY that edge functions get automatically.

// No imports beyond our own files: see claude.ts for why.
import { ClaudeError } from "./claude.ts";
import { database } from "./db.ts";
import type { Fact } from "./ground.ts";
import { type EdgeRow, type FriendMap, type FriendPlace, type FriendRow, nycNow, plan, type PoiRow, type Snapshot, type Sources, type Turn } from "./planner.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const PER_HOUR = 30;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    return json({ error: "not_configured", message: "The assistant isn't switched on yet." }, 503);
  }
  const db = database(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Signed in only: the AI is a Pinky+ feature.
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const user = await db.user(token);
  if (!user) return json({ error: "sign_in", message: "Sign in to use AI search." }, 401);

  const { data: allowed } = await db.rpc("assistant_allow", { p_client: user.id, p_per_hour: PER_HOUR });
  if (allowed === false) return json({ error: "slow_down", message: "That's a lot of questions. Try again in a bit." }, 429);

  let body: { question?: string; snapshot?: Snapshot; history?: Turn[] };
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const question = (body.question ?? "").trim().slice(0, 500);
  if (!question) return json({ error: "bad_request", message: "Ask something." }, 400);
  const snap = body.snapshot ?? {};

  // Pinky+ gate: checked (and a free try taken) only once the request is good.
  const { data: gate, error: gateError } = await db.rpc("plus_take", { p_user: user.id });
  if (gateError) return json({ error: "upstream", message: "The assistant hit a snag. Try again." }, 502);
  if (gate === "paywall") return json({ error: "paywall", message: "Your free plans are used. Pinky+ keeps them coming." }, 402);
  const giveBack = async () => {
    if (gate === "free") await db.rpc("plus_refund", { p_user: user.id });
  };

  // Where distances are measured from: you (when your phone shares it), else where the map is looking.
  const okPoint = (p?: { lat: number; lng: number }) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng);
  const here = okPoint(snap.here) ? { lat: snap.here!.lat, lng: snap.here!.lng } : null;
  const origin = here ?? (okPoint(snap.looking_at) ? { lat: snap.looking_at!.lat, lng: snap.looking_at!.lng } : { lat: 40.7306, lng: -73.9866 });

  // Friends, edges and memory, from the database (never from the phone).
  const [friendsRes, favoritesRes, edgesRes, memoryRes] = await Promise.all([
    db.rpc<FriendRow[]>("ai_friends", { p_user: user.id }),
    db.rpc<FriendPlace[]>("ai_friend_places", { p_user: user.id, p_lat: origin.lat, p_lng: origin.lng, p_min_score: 8, p_limit: 40 }),
    db.rpc<EdgeRow[]>("ai_edges", { p_user: user.id, p_limit: 6 }),
    db.rpc<string[]>("ai_memory_get", { p_user: user.id }),
  ]);
  const friends = friendsRes.data ?? [];

  const rows = async <T>(p: Promise<{ data: unknown; error: { message: string } | null }>): Promise<T[]> => {
    const { data, error } = await p;
    if (error) throw new Error(error.message);
    return (data ?? []) as T[];
  };
  const sources: Sources = {
    searchPlaces: (q, lat, lng) => rows<PoiRow>(db.rpc("search_pois", { p_q: q, p_lat: lat, p_lng: lng, p_limit: 10 })),
    // Extra rows so the list is still full after chains are dropped.
    placesNear: (a) =>
      rows<PoiRow>(db.rpc("pois_near", { p_lat: a.lat, p_lng: a.lng, p_category: a.category ?? null, p_kind: a.kind ?? null, p_radius_m: a.radius_m ?? 800, p_limit: 24 })),
    friendPlacesNear: (a) =>
      rows<FriendPlace>(db.rpc("ai_friend_places", {
        p_user: user.id,
        p_lat: a.lat,
        p_lng: a.lng,
        p_radius_m: a.radius_m ?? 1500,
        p_category: a.category ?? null,
        p_kind: a.kind ?? null,
        p_min_score: a.min_score ?? null,
        p_limit: 25,
      })),
    friendMap: async (name) => {
      const { data, error } = await db.rpc<FriendMap[]>("ai_friend_map", { p_user: user.id, p_friend: name });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    findNeighborhood: (name) => rows<{ name: string; borough: string; lat: number; lng: number }>(db.rpc("find_neighborhood", { p_name: name })),
    enrich: async (picks) => {
      const { data } = await db.rpc<Fact[]>("ai_enrich", { p_user: user.id, p_picks: picks });
      return data ?? [];
    },
  };

  try {
    const result = await plan(
      {
        question,
        snapshot: snap,
        history: (body.history ?? []).filter((h) => (h.role === "user" || h.role === "assistant") && typeof h.text === "string"),
        friends,
        favorites: favoritesRes.data ?? [],
        edges: edgesRes.data ?? [],
        memory: memoryRes.data ?? [],
        here,
        origin,
        now: nycNow(),
      },
      sources,
      { apiKey },
    );
    const log = { event: "assistant_usage", gate, friends: friends.length, ...result.usage };
    if (result.kind === "refusal") {
      console.log(JSON.stringify({ ...log, outcome: "refusal" }));
      return json({ reply: "I can't help with that one. Ask me about places in New York.", picks: [], follow_ups: [] });
    }
    if (result.kind === "unparsed") {
      console.log(JSON.stringify({ ...log, outcome: "unparsed", stop: result.stop }));
      await giveBack();
      return json({ reply: "I lost my train of thought. Try asking again?", picks: [] }, 502);
    }
    const { answer, fixes } = result;
    console.log(JSON.stringify({ ...log, outcome: "answer", picks: answer.picks.length, fixes }));

    // What you said about yourself that should hold next time (you can see and clear it).
    let remembered: string[] = [];
    if (answer.remember.length) {
      const { data } = await db.rpc<string[]>("ai_memory_add", { p_user: user.id, p_facts: answer.remember });
      remembered = data ?? [];
    }
    const { remember: _r, ...out } = answer;
    return json({ ...out, remembered });
  } catch (err) {
    await giveBack();
    if (err instanceof ClaudeError && err.status === 429) return json({ error: "busy", message: "Lots of people asking right now. Try again in a minute." }, 429);
    if (err instanceof ClaudeError) {
      console.log(JSON.stringify({ event: "assistant_upstream", status: err.status, message: err.message.slice(0, 300) }));
      return json({ error: "upstream", message: "The assistant hit a snag. Try again." }, 502);
    }
    console.log(JSON.stringify({ event: "assistant_error", message: err instanceof Error ? err.message.slice(0, 300) : "unknown" }));
    return json({ error: "upstream", message: "The assistant hit a snag. Try again." }, 502);
  }
});
