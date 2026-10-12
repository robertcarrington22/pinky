// Ask Pinky: the planning brain behind AI search (Pinky+). Not a restaurant search engine:
// it reads your taste from your own scores and notes, weighs your friends' scores by how
// closely their taste tracks yours, checks the web for what reviewers say and whether a place
// is open, and answers with a few picks the app puts on the map (Robert, Oct 12, 2026).
//
// What goes in:
//   - From the app: a compact snapshot of your map (your places with score, kind and latest
//     note; your list), the local time, where the map is looking, and where you are when your
//     phone shares it (rounded to ~100 m, used for this answer only, never stored or logged).
//   - From the database (service role, your account only, under the app's own rules): your
//     friends with taste match, their best places near you with who went, each score and any
//     note they shared (ai_friends, ai_friend_places), and a tool for every friend score
//     around any point.
//   - Computed here: how you score (your average, how rare a 9 is) and what you rate highest.
// What comes out: a one-line read of your taste, a short reply, and 2-5 picks. Each pick is
// enriched here, not by the model: the place on Pinky, your own visit, every friend who went
// with their score (ai_enrich), and the distance and walk from you.
//
// Pinky+ is enforced here. Callers must be signed in (their access token in Authorization).
// Before any model call, plus_take answers 'plus' (subscribed or in trial), 'free' (one of
// the 3 free tries, now used) or 'paywall' (402). A free try that fails on our side is handed
// back (plus_refund).
//
// Token budget (see docs/DESIGN.md §17): the static prefix (tools + system) and your map
// snapshot are separate cache entries, so every tool-loop step and any follow-up within five
// minutes re-reads them at the cache rate. Context is compact lines, not JSON. Usage is
// logged per question.
//
// Secrets: ANTHROPIC_API_KEY (set with `supabase secrets set`), plus the
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY that edge functions get automatically.

import Anthropic from "npm:@anthropic-ai/sdk@0.132.0";
import { betaTool } from "npm:@anthropic-ai/sdk@0.132.0/helpers/beta/json-schema";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const CATEGORIES = ["food", "coffee", "bar", "music", "museum", "park", "view", "shop", "other"] as const;
// Kinds from app/src/lib/kinds.ts (KIND_IDS); keep in sync. A kind is finer than a category: a butcher is a shop.
const KINDS = ["butcher", "fishmarket", "cheese", "liquor", "sweets", "market", "bodega", "grocery", "books", "records", "clothes", "flowers", "plants", "boba", "tea", "coffee", "karaoke", "winebar", "beer", "jazz", "comedy", "theater", "cinema", "club", "gallery", "publicart", "dogpark", "playground", "beach", "waterfront", "trail", "garden", "rooftop", "bridge", "monument", "pizza", "bagel", "bakery", "dessert", "noodles", "sushi", "chinese", "tacos", "burger", "chicken", "bbq", "steak", "seafood", "breakfast", "deli", "street", "juice", "plant", "shop", "bar", "venue", "museum", "park", "view", "restaurant"] as const;
const PER_HOUR = 30;
const MAX_BEEN = 60;
/** Walking pace for "6 min walk": about 4.8 km/h. */
const WALK_M_PER_MIN = 80;
// National chains the assistant shouldn't recommend; dropped from tool results before the model sees them.
const CHAINS = /^(starbucks|dunkin|mcdonald|burger king|wendy|subway|chipotle|taco bell|kfc|popeyes|domino'?s|papa john|pizza hut|7-eleven|duane reade|cvs|walgreens|rite aid|chase|bank of america|t-mobile|verizon|at&t|gamestop|panera|le pain quotidien|pret a manger|potbelly|five guys|shake shack)\b/i;

const SYSTEM = `You are Pinky, the planning brain inside someone's personal map of New York. They're fairly new to the city. They score places 0-10 in tenths, write short notes about what they thought, keep a list of places they want to try, and follow friends whose maps they can see. You are not a restaurant search engine. You know this person's taste and their friends', and you choose the way a friend who has lived here for years would.

The first message holds:
- MAP SNAPSHOT: places they've been (their score, kind, latest note) and their list.
- THEIR TASTE: how they score (their average, how rare a 9 is) and the kinds of places they rate highest and lowest.
- FRIENDS: who they follow, each with a taste match (how closely that friend's scores track theirs, once they share 3+ places) and how many places that friend has scored.
- FRIENDS' FAVORITES: friends' 8+ places nearest them, with who went, each score, and any note the friend shared.
Tools: search_places (our NYC directory by name), places_near (by category or kind), friends_places_near (every friend score around a point, the low ones too), find_neighborhood, web_search.
The last message gives the local time, where they are (when their phone shares it) or where their map is looking, and what they ask.

Think before you choose (silently):
1. The ask: what, where, when, budget, who's coming, the occasion and the mood (a date, a catch-up, solo, a celebration, something quick).
2. Their taste: find the thread in their 9s and their notes, beyond the cuisine: the size and feel of the room, noise, light, the dishes, drinks, price, service, the neighborhoods. Notice what they score low and how hard they score: their 8 may be someone else's 9. Taste is the point; the category alone is not.
3. Gather: friends' places around the right spot (friends_places_near), their list, then new finds (places_near, search_places), then the web for reviews and current details.
4. Choose by fit to their taste and the ask. Trust, in order: their own scores and notes, then friends' scores weighted by taste match (a 9 from an 80% match is strong, from a 50% match weak, several friends agreeing stronger still), then reviewers. Never send them back to a place they scored 6 or under. Skip places friends scored 5 or under unless asked. Don't repeat places they've been unless they ask for a favorite or it is plainly the best answer; their list comes first when it fits.
5. Check what the ask depends on with web search: open at that time for "now", "tonight" or a named day; walk-in or booking; real menu prices; what reviewers praise or warn about (Google rating and count, The Infatuation, Eater, NYT, Yelp). Report only what the results say.
6. Distance: "near me", "now", "tonight" and "walk" mean within about a 15-minute walk (1.2 km) of where they are. Otherwise keep it reasonable and let distance break ties.

Two people ("Mo and I", "with Priya"): find places both would love. Use both maps: the friend's high scores where they overlap with this person's taste, places one of them loved that the other hasn't tried, and new finds that fit both.

Never invent a place, a friend, a score, a rating, hours or a coordinate. Friends and their scores come only from the FRIENDS blocks or friends_places_near. Ratings, hours and prices come only from web results you saw. Every pick comes from the snapshot, FRIENDS' FAVORITES or a tool row: use that row's id as poi_id when it has one (snapshot places have none: null) and its lat,lng.

Output:
taste_read: one line in second person on what you see in their taste, under 14 words, only what their scores and notes support ("You like small, loud rooms, handmade pasta and natural wine; you score hard."). "" if they've scored fewer than 3 places.
reply: one to three sentences, under 60 words, no markdown, warm and specific, like a friend who knows the city.
picks: 2-5 (3-4 when planning). For each:
- why: under 18 words, the real reason it fits them: a friend and their score, their own score, or what reviewers say.
- like: an anchor in their own map when one is honest, under 10 words: "Like Lilia (your 9.4), but quieter". "" if none.
- vibe: 2-4 short descriptors of the room and the feel, from notes or reviews, joined by " · " ("candlelit · counter seats · loud"). "" if unknown.
- reviews: from web results only, like "Google 4.6 (2,100) · Infatuation 8.4". "" if you didn't look or found none.
- review_note: what reviewers praise or warn, under 12 words. "" if none.
- source: "yours" (been), "list" (on their list), "friend" (a friend went), "new" (from a tool or the web).
- poi_id, lat, lng, category: from the row.
Off-topic questions get a one-line reply about what you can help with and no picks.

understood: the request in parts, each a few words or null: what (cuisine or kind of place, "Italian"), where ("West Village", "near me"), budget_pp (dollars per person as a number, or null), order (what they'll have, "2 drinks + an entrée"), party (number of people, or null), when ("tonight", "Saturday brunch").

Prices: estimate what each person spends for exactly the order they described (or a typical order), from real menu prices (search "<place> menu prices" when you don't know them). All-in per person = items x 1.29 for NYC sales tax (8.875%) and a 20% tip. cost_pp is that, a whole number of dollars, or null if you don't know prices. cost_note says the math briefly in words ("pasta ~$30, two glasses ~$36, tax and tip in"), under 12 words, or "". fit, when they gave a budget: "under" (at least 10% below), "around" (within 10%), "over" (more than 10% above); otherwise "unknown". Recommend places that fit the budget; at most one "over" pick, and say so in its why.`;

const ANSWER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["taste_read", "reply", "understood", "picks"],
  properties: {
    taste_read: { type: "string" },
    reply: { type: "string" },
    understood: {
      type: "object",
      additionalProperties: false,
      required: ["what", "where", "budget_pp", "order", "party", "when"],
      properties: {
        what: { anyOf: [{ type: "string" }, { type: "null" }] },
        where: { anyOf: [{ type: "string" }, { type: "null" }] },
        budget_pp: { anyOf: [{ type: "integer" }, { type: "null" }] },
        order: { anyOf: [{ type: "string" }, { type: "null" }] },
        party: { anyOf: [{ type: "integer" }, { type: "null" }] },
        when: { anyOf: [{ type: "string" }, { type: "null" }] },
      },
    },
    picks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "why", "like", "vibe", "reviews", "review_note", "source", "poi_id", "lat", "lng", "category", "cost_pp", "cost_note", "fit"],
        properties: {
          name: { type: "string" },
          why: { type: "string" },
          like: { type: "string" },
          vibe: { type: "string" },
          reviews: { type: "string" },
          review_note: { type: "string" },
          source: { type: "string", enum: ["yours", "list", "friend", "new"] },
          poi_id: { anyOf: [{ type: "string" }, { type: "null" }] },
          lat: { type: "number" },
          lng: { type: "number" },
          category: { type: "string", enum: [...CATEGORIES] },
          cost_pp: { anyOf: [{ type: "integer" }, { type: "null" }] },
          cost_note: { type: "string" },
          fit: { type: "string", enum: ["under", "around", "over", "unknown"] },
        },
      },
    },
  },
} as const;

type Friendly = { id: string; name: string; score: number; note: string | null };
type Pick = {
  name: string;
  why: string;
  like: string;
  vibe: string;
  reviews: string;
  review_note: string;
  source: string;
  poi_id: string | null;
  lat: number;
  lng: number;
  category: string;
  cost_pp: number | null;
  cost_note: string;
  fit: string;
  // Added here after the model answers.
  place_id?: string | null;
  yours?: { status: "been" | "want"; score: number | null } | null;
  friends?: Friendly[];
  distance_m?: number;
  walk_min?: number;
  distance_from?: "you" | "map";
};
type Answer = { taste_read: string; reply: string; understood?: Record<string, string | number | null>; picks: Pick[] };

// What the app sends (app/src/lib/snapshot.ts). `friends` is ignored: the database is the truth.
type Snapshot = {
  now?: string;
  looking_at?: { neighborhood: string | null; lat: number; lng: number };
  here?: { lat: number; lng: number };
  been?: { name: string; neighborhood: string; category: string; kind?: string; score: number | null; comment?: string; lat: number; lng: number }[];
  list?: { name: string; neighborhood: string; category: string; lat: number; lng: number }[];
};
type PoiRow = { id: string; name: string; category: string; kind?: string | null; lat: number; lng: number; distance_m: number };
type FriendRow = { id: string; name: string; in_common: number; taste_match: number | null; scored: number };
type FriendPlace = {
  place_id: string;
  name: string;
  category: string;
  kind: string | null;
  neighborhood: string | null;
  lat: number;
  lng: number;
  distance_m: number;
  best: number;
  people: Friendly[];
  your_status: "been" | "want" | null;
  your_score: number | null;
};

const clean = (s: unknown, max = 80) => String(s ?? "").replace(/[\n|]+/g, " ").trim().slice(0, max);
const ll = (lat: number, lng: number) => `${lat.toFixed(4)},${lng.toFixed(4)}`;
const km = (m: number) => (m < 950 ? `${Math.round(m / 10) * 10}m` : `${(m / 1000).toFixed(1)}km`);
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Great-circle distance in metres. */
function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** Their own map, as compact lines (about half the tokens of the JSON). */
function mapText(s: Snapshot): string {
  const been = (s.been ?? []).slice(0, MAX_BEEN).map((b) =>
    [clean(b.name), clean(b.neighborhood, 40), b.kind ? `${b.category}/${b.kind}` : b.category, b.score ?? "?", b.comment ? `"${clean(b.comment, 120)}"` : "", ll(b.lat, b.lng)].join(" | ")
  );
  const list = (s.list ?? []).map((l) => [clean(l.name), clean(l.neighborhood, 40), l.category, ll(l.lat, l.lng)].join(" | "));
  return [
    "BEEN (name | neighborhood | category/kind | their score | latest note | lat,lng)",
    ...(been.length ? been : ["(nothing yet)"]),
    "",
    "THEIR LIST (name | neighborhood | category | lat,lng)",
    ...(list.length ? list : ["(empty)"]),
  ].join("\n");
}

/** How they score and what they rate highest, so the model reads their 8s and 9s right. */
function tasteText(s: Snapshot): string {
  const scored = (s.been ?? []).filter((b): b is typeof b & { score: number } => typeof b.score === "number");
  if (scored.length < 3) return "THEIR TASTE\nToo few scores to read yet; lean on the ask, friends and reviews.";
  const mean = scored.reduce((t, b) => t + b.score, 0) / scored.length;
  const nines = scored.filter((b) => b.score >= 9).length;
  const lows = scored.filter((b) => b.score <= 5).length;
  const groups = new Map<string, number[]>();
  for (const b of scored) {
    const key = b.kind && b.kind !== b.category ? b.kind : b.category;
    groups.set(key, [...(groups.get(key) ?? []), b.score]);
  }
  const avg = [...groups].filter(([, v]) => v.length >= 2).map(([k, v]) => ({ k, n: v.length, a: v.reduce((t, x) => t + x, 0) / v.length }));
  const top = avg.sort((x, y) => y.a - x.a).slice(0, 4).map((g) => `${g.k} ${fmt(Math.round(g.a * 10) / 10)} (${g.n})`);
  const bottom = avg.length > 4 ? avg.slice(-2).map((g) => `${g.k} ${fmt(Math.round(g.a * 10) / 10)} (${g.n})`) : [];
  const hoods = new Map<string, number>();
  for (const b of scored) if (b.neighborhood) hoods.set(b.neighborhood, (hoods.get(b.neighborhood) ?? 0) + 1);
  const where = [...hoods].sort((x, y) => y[1] - x[1]).slice(0, 4).map(([h, n]) => `${h} (${n})`);
  const style = mean < 6.8 ? "they score hard" : mean > 8 ? "they score generously" : "they score about average";
  return [
    "THEIR TASTE",
    `${scored.length} places scored; average ${fmt(Math.round(mean * 10) / 10)}, so ${style}. 9+: ${nines} of ${scored.length}. 5 or under: ${lows}.`,
    top.length ? `Highest by kind (average, count): ${top.join("; ")}.` : "",
    bottom.length ? `Lowest by kind: ${bottom.join("; ")}.` : "",
    where.length ? `Most of their map: ${where.join(", ")}.` : "",
    "Read their 9s and notes for the rest: the rooms, noise, dishes, drinks and price they love.",
  ].filter(Boolean).join("\n");
}

function friendPlaceLine(f: FriendPlace): string {
  const who = f.people.map((p) => `${clean(p.name, 30)} ${fmt(p.score)}${p.note ? ` "${clean(p.note, 100)}"` : ""}`).join("; ");
  const you = f.your_status === "been" ? `you ${f.your_score === null ? "?" : fmt(f.your_score)}` : f.your_status === "want" ? "on your list" : "new to you";
  return [f.place_id, clean(f.name), clean(f.neighborhood ?? "", 40), f.kind ? `${f.category}/${f.kind}` : f.category, who, you, km(f.distance_m), ll(f.lat, f.lng)].join(" | ");
}

function friendsText(friends: FriendRow[], favorites: FriendPlace[], fromYou: boolean): string {
  if (!friends.length) return "FRIENDS\n(they don't follow anyone yet; no friend scores to use)";
  return [
    "FRIENDS (name | taste match with them | places in common | places scored)",
    ...friends.map((f) => [clean(f.name, 30), f.taste_match === null ? "not enough in common yet" : `${f.taste_match}%`, f.in_common, f.scored].join(" | ")),
    "",
    `FRIENDS' FAVORITES, best first (id | name | neighborhood | category/kind | who went: score "shared note" | them | distance from ${fromYou ? "them" : "the map"} | lat,lng)`,
    ...(favorites.length ? favorites.map(friendPlaceLine) : ["(none yet)"]),
  ].join("\n");
}

/** Tool rows as compact lines, chains removed. */
function poiLines(rows: PoiRow[] | null, limit = 12): string {
  const kept = (rows ?? []).filter((r) => !CHAINS.test(r.name)).slice(0, limit);
  if (!kept.length) return "no results";
  return kept.map((r) => [r.id, clean(r.name), r.kind ? `${r.category}/${r.kind}` : r.category, ll(r.lat, r.lng), `${Math.round(r.distance_m)}m`].join(" | ")).join("\n");
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  if (!Deno.env.get("ANTHROPIC_API_KEY")) {
    return json({ error: "not_configured", message: "The assistant isn't switched on yet." }, 503);
  }
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Signed in only: the AI is a Pinky+ feature.
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = token ? await db.auth.getUser(token) : { data: { user: null } };
  const user = auth?.user;
  if (!user) return json({ error: "sign_in", message: "Sign in to use AI search." }, 401);

  const { data: allowed } = await db.rpc("assistant_allow", { p_client: user.id, p_per_hour: PER_HOUR });
  if (allowed === false) return json({ error: "slow_down", message: "That's a lot of questions. Try again in a bit." }, 429);

  let body: { question?: string; snapshot?: Snapshot; history?: { role: "user" | "assistant"; text: string }[] };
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
  const here = snap.here && Number.isFinite(snap.here.lat) && Number.isFinite(snap.here.lng) ? snap.here : null;
  const origin = here ?? (snap.looking_at ? { lat: snap.looking_at.lat, lng: snap.looking_at.lng } : { lat: 40.7306, lng: -73.9866 });

  // Friends, from the database (never from the phone).
  const [friendsRes, favoritesRes] = await Promise.all([
    db.rpc("ai_friends", { p_user: user.id }),
    db.rpc("ai_friend_places", { p_user: user.id, p_lat: origin.lat, p_lng: origin.lng, p_min_score: 8, p_limit: 40 }),
  ]);
  const friends = (friendsRes.data ?? []) as FriendRow[];
  const favorites = (favoritesRes.data ?? []) as FriendPlace[];

  // Tools: lookups in our own NYC directory and in friends' maps, answered in compact lines.
  const searchPlaces = betaTool({
    name: "search_places",
    description: "Find New York places by name (typo-tolerant), nearest to a point first. Rows: id | name | category/kind | lat,lng | distance.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" }, lat: { type: "number" }, lng: { type: "number" } },
      required: ["query", "lat", "lng"],
      additionalProperties: false,
    },
    run: async ({ query, lat, lng }) => {
      const { data, error } = await db.rpc("search_pois", { p_q: query, p_lat: lat, p_lng: lng, p_limit: 10 });
      return error ? `error: ${error.message}` : poiLines(data as PoiRow[], 6);
    },
  });

  const placesNear = betaTool({
    name: "places_near",
    description: "Places around a point, optionally one category or one kind (e.g. butcher, ramen via noodles, jazz), nearest first. Walkable is about 800m. Rows: id | name | category/kind | lat,lng | distance.",
    inputSchema: {
      type: "object",
      properties: {
        lat: { type: "number" },
        lng: { type: "number" },
        category: { type: "string", enum: [...CATEGORIES] },
        kind: { type: "string", enum: [...KINDS] },
        radius_m: { type: "integer", description: "Max 3000" },
      },
      required: ["lat", "lng"],
      additionalProperties: false,
    },
    run: async ({ lat, lng, category, kind, radius_m }) => {
      // Ask for extra rows so the list is still full after chains are dropped.
      const { data, error } = await db.rpc("pois_near", {
        p_lat: lat,
        p_lng: lng,
        p_category: category ?? null,
        p_kind: kind ?? null,
        p_radius_m: radius_m ?? 800,
        p_limit: 24,
      });
      return error ? `error: ${error.message}` : poiLines(data as PoiRow[]);
    },
  });

  const friendsPlacesNear = betaTool({
    name: "friends_places_near",
    description:
      "Every place their friends have scored around a point (low scores too), best first, with who went, each score and any shared note. Use it to find friend-approved places near a spot and to avoid places friends disliked. Rows: id | name | neighborhood | category/kind | who: score \"note\" | them | distance | lat,lng.",
    inputSchema: {
      type: "object",
      properties: {
        lat: { type: "number" },
        lng: { type: "number" },
        radius_m: { type: "integer", description: "Default 1500, max 5000" },
        category: { type: "string", enum: [...CATEGORIES] },
        kind: { type: "string", enum: [...KINDS] },
        min_score: { type: "number" },
      },
      required: ["lat", "lng"],
      additionalProperties: false,
    },
    run: async ({ lat, lng, radius_m, category, kind, min_score }) => {
      if (!friends.length) return "they don't follow anyone yet";
      const { data, error } = await db.rpc("ai_friend_places", {
        p_user: user.id,
        p_lat: lat,
        p_lng: lng,
        p_radius_m: radius_m ?? 1500,
        p_category: category ?? null,
        p_kind: kind ?? null,
        p_min_score: min_score ?? null,
        p_limit: 25,
      });
      if (error) return `error: ${error.message}`;
      const rows = (data ?? []) as FriendPlace[];
      return rows.length ? rows.map(friendPlaceLine).join("\n") : "no friend has scored a place there";
    },
  });

  const findNeighborhood = betaTool({
    name: "find_neighborhood",
    description: "A point inside a New York neighborhood ('bed stuy', 'LES') to search around.",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
      additionalProperties: false,
    },
    run: async ({ name }) => {
      const { data, error } = await db.rpc("find_neighborhood", { p_name: name });
      if (error) return `error: ${error.message}`;
      const rows = (data ?? []) as { name: string; borough: string; lat: number; lng: number }[];
      return rows.length ? rows.map((r) => `${r.name}, ${r.borough} @${ll(r.lat, r.lng)}`).join("\n") : "no match";
    },
  });

  // Live web search for reviews, hours, booking and menu prices, kept to a few lookups per question.
  const webSearch = {
    type: "web_search_20250305",
    name: "web_search",
    max_uses: 6,
    user_location: { type: "approximate", city: "New York", region: "New York", country: "US", timezone: "America/New_York" },
  } as const;

  // Message order is cache order: their map first (its own cache entry, stable across tool steps
  // and follow-ups), then taste and friends (which follow where they are), then earlier turns,
  // then the volatile time, place and question.
  const where = here
    ? `They are at ${ll(here.lat, here.lng)} (their phone, about 100 m); the map is looking at ${snap.looking_at?.neighborhood ?? "somewhere in NYC"}.`
    : snap.looking_at
      ? `Their location is off. The map is looking at ${snap.looking_at.neighborhood ?? "somewhere in NYC"} @${ll(snap.looking_at.lat, snap.looking_at.lng)}; treat that as where they are.`
      : "Location unknown.";
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: "user",
      content: [
        { type: "text", text: `<map_snapshot>\n${mapText(snap)}\n</map_snapshot>`, cache_control: { type: "ephemeral" } },
        { type: "text", text: `<taste>\n${tasteText(snap)}\n</taste>\n\n<friends>\n${friendsText(friends, favorites, !!here)}\n</friends>`, cache_control: { type: "ephemeral" } },
      ],
    },
  ];
  for (const h of (body.history ?? []).slice(-6)) {
    messages.push({ role: h.role, content: h.text.slice(0, 600) });
  }
  messages.push({ role: "user", content: `Now: ${clean(snap.now, 30) || "unknown"}. ${where}\n\n${question}` });

  const anthropic = new Anthropic();
  const usage = { steps: 0, input: 0, cache_write: 0, cache_read: 0, output: 0 };
  try {
    const runner = anthropic.beta.messages.toolRunner({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      max_iterations: 8,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      // Static prefix (tools + system) is one cache entry; the automatic breakpoint caches the
      // growing tool-loop tail between steps.
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      cache_control: { type: "ephemeral" },
      // Reading taste, weighing friends and checking the web: medium effort, quick but careful.
      output_config: { effort: "medium", format: { type: "json_schema", schema: ANSWER_SCHEMA } },
      // deno-lint-ignore no-explicit-any
      tools: [searchPlaces, placesNear, friendsPlacesNear, findNeighborhood, webSearch as any],
      messages,
    });
    let final: Anthropic.Beta.BetaMessage | undefined;
    for await (const message of runner) {
      final = message;
      usage.steps += 1;
      usage.input += message.usage.input_tokens;
      usage.cache_write += message.usage.cache_creation_input_tokens ?? 0;
      usage.cache_read += message.usage.cache_read_input_tokens ?? 0;
      usage.output += message.usage.output_tokens;
    }
    console.log(JSON.stringify({ event: "assistant_usage", gate, friends: friends.length, ...usage }));
    if (!final) {
      await giveBack();
      return json({ reply: "I lost my train of thought. Try asking again?", picks: [] }, 502);
    }

    if (final.stop_reason === "refusal") {
      return json({ reply: "I can't help with that one. Ask me about places in New York.", picks: [] });
    }
    // With web search the answer can come in more than one text block; the JSON is the last.
    const texts = final.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text);
    const text = texts.length > 1 ? texts.join("") : (texts[0] ?? "");
    let answer: Answer | undefined;
    for (const candidate of [text, ...texts.slice().reverse()]) {
      try {
        answer = JSON.parse(candidate);
        break;
      } catch {
        // try the next block
      }
    }
    if (!answer) {
      console.log(JSON.stringify({ event: "assistant_unparsed", stop: final.stop_reason, blocks: final.content.map((b) => b.type) }));
      await giveBack();
      return json({ reply: "I lost my train of thought. Try asking again?", picks: [] }, 502);
    }
    // Keep only picks with real coordinates in the five boroughs.
    answer.picks = (answer.picks ?? [])
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat > 40.47 && p.lat < 40.92 && p.lng > -74.27 && p.lng < -73.68)
      .slice(0, 5);

    // The facts the app shows come from the database and arithmetic, never from the model:
    // the place on Pinky, your visit, every friend who went with their score, the distance.
    const { data: extra } = await db.rpc("ai_enrich", {
      p_user: user.id,
      p_picks: answer.picks.map((p) => ({ poi_id: p.poi_id, name: p.name, lat: p.lat, lng: p.lng })),
    });
    const facts = (extra ?? []) as { place_id: string | null; yours: Pick["yours"]; friends: Friendly[] }[];
    answer.picks = answer.picks.map((p, i) => {
      const f = facts[i];
      const d = metres(origin, p);
      const yours = f?.yours ?? null;
      const friendsWent = f?.friends ?? [];
      const source = yours?.status === "been" ? "yours" : yours?.status === "want" ? "list" : friendsWent.length ? "friend" : p.source === "friend" ? "new" : p.source;
      return {
        ...p,
        source,
        place_id: f?.place_id ?? null,
        yours,
        friends: friendsWent,
        distance_m: Math.round(d),
        walk_min: Math.max(1, Math.round(d / WALK_M_PER_MIN)),
        distance_from: here ? "you" : "map",
      };
    });
    return json(answer);
  } catch (err) {
    await giveBack();
    if (err instanceof Anthropic.RateLimitError) return json({ error: "busy", message: "Lots of people asking right now. Try again in a minute." }, 429);
    if (err instanceof Anthropic.APIError) {
      console.log(JSON.stringify({ event: "assistant_upstream", status: err.status, message: err.message.slice(0, 300) }));
      return json({ error: "upstream", message: "The assistant hit a snag. Try again." }, 502);
    }
    throw err;
  }
});
