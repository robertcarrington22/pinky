// Ask Places: the pocket assistant. The app sends a question plus a compact snapshot
// of your map (your places, list, friends' favorites, where you're looking, local
// time); Claude can look things up in our NYC places directory and answers with a
// short reply and a few picks the app puts on the map.
//
// Places+ (plus: true) is the planning search: "Italian in the West Village, $75 a person
// for two drinks and an entree". It reads the request into parts (what, where, budget,
// order, party, when), checks real menus and prices with web search, works out an
// all-in cost per person (NYC tax + tip), and pins every pick to our directory so the
// coordinates are ours, never the web's. TODO(accounts): the server trusts the app's
// `plus` flag until sign-in and App Store receipts land; then check the entitlement here.
//
// Token budget (see docs/DESIGN.md §17): the static prefix (tools + system) and the
// map snapshot are separate cache entries, so every tool-loop step and any follow-up
// within five minutes re-reads them at the cache rate. The snapshot and tool results
// are compact lines, not JSON objects. Usage is logged per question.
//
// Secrets: ANTHROPIC_API_KEY (set with `supabase secrets set`), plus the
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY that edge functions get automatically.

import Anthropic from "npm:@anthropic-ai/sdk@0.132.0";
import { betaTool } from "npm:@anthropic-ai/sdk@0.132.0/helpers/beta/json-schema";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-id",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const CATEGORIES = ["food", "coffee", "bar", "music", "museum", "park", "view", "shop", "other"] as const;
// Kinds from app/src/lib/kinds.ts (KIND_IDS); keep in sync. A kind is finer than a category: a butcher is a shop.
const KINDS = ["butcher", "fishmarket", "cheese", "liquor", "sweets", "market", "bodega", "grocery", "books", "records", "clothes", "flowers", "plants", "boba", "tea", "coffee", "karaoke", "winebar", "beer", "jazz", "comedy", "theater", "cinema", "club", "gallery", "publicart", "dogpark", "playground", "beach", "waterfront", "trail", "garden", "rooftop", "bridge", "monument", "pizza", "bagel", "bakery", "dessert", "noodles", "sushi", "chinese", "tacos", "burger", "chicken", "bbq", "steak", "seafood", "breakfast", "deli", "street", "juice", "plant", "shop", "bar", "venue", "museum", "park", "view", "restaurant"] as const;
const PER_HOUR = 30;
const MAX_BEEN = 50;
// National chains the assistant shouldn't recommend; dropped from tool results before the model sees them.
const CHAINS = /^(starbucks|dunkin|mcdonald|burger king|wendy|subway|chipotle|taco bell|kfc|popeyes|domino'?s|papa john|pizza hut|7-eleven|duane reade|cvs|walgreens|rite aid|chase|bank of america|t-mobile|verizon|at&t|gamestop|panera|le pain quotidien|pret a manger|potbelly|five guys|shake shack)\b/i;

const SYSTEM = `You are Places, a pocket guide to New York inside someone's personal map app. They're fairly new to the city. They score places 0-10, write short comments about what they thought, keep a list of places they want to try, and follow a few friends.

The first message holds a snapshot of their map: places they've been (with their score and latest comment), their list, and friends' favorites. The last message says when it is, where their map is looking, and what they're asking. Their high scores and comments tell you their taste, their list is what they already want, and friends' 9s and 10s are the best discoveries.

Answer like a friend who knows the city: specific, warm, brief. Recommend 2-5 places, usually mixing their list or a friend's favorite with at most one or two new finds. The snapshot often answers the question on its own; use tools only for places it doesn't cover, and run independent lookups in parallel. Never invent a place or a coordinate: every pick comes from the snapshot or a tool result. Prefer independent spots over chains, keep it walkable for "nearby", and respect the time of day.

reply: one to three sentences, under 60 words, no markdown. Each pick's "why" is under 18 words and sounds like a friend (name their own score, comment or the friend when it applies). source: "yours" (been), "list" (on their list), "friend" (a friend's place), "new" (from a tool). poi_id: from a tool result, else null. Off-topic questions get a one-line reply about what you can help with and no picks.

understood: the request in parts, each a few words or null: what (cuisine or kind of place, "Italian"), where ("West Village", "near me"), budget_pp (dollars per person as a number, or null), order (what they'll have, "2 drinks + an entrée"), party (number of people, or null), when ("tonight", "Saturday brunch").

cost_pp, cost_note, fit: leave cost_pp null, cost_note "" and fit "unknown" unless you know prices.`;

const PLUS = `
PLANNING MODE (Places+). You can search the web. Use it to get it right, not to pad:
- Read the request into its parts first (understood). Match what they asked: the cuisine, the neighborhood (or walkable to it), the time.
- Budget: estimate what each person spends for exactly the order they described, from real menu prices (search "<place> menu prices" when you don't know them). All-in per person = (items) x 1.29 for NYC sales tax (8.875%) and a 20% tip. Put that in cost_pp (a whole number of dollars), and in cost_note say the math briefly in words ("pasta ~$30, two glasses ~$36, tax and tip in"), under 12 words. fit: "under" (at least 10% below budget), "around" (within 10%), "over" (more than 10% above). Recommend places that fit; at most one "over" pick, and say so in its why.
- Every pick must exist in our directory: find it with search_places (near the neighborhood) and use that row's poi_id and lat,lng. If you can't find it there, drop it. Never take coordinates from the web.
- Prefer their list and friends' favorites when they fit; fill with new finds. 3-4 picks.`;

const ANSWER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "understood", "picks"],
  properties: {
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
        required: ["name", "why", "source", "poi_id", "lat", "lng", "category", "cost_pp", "cost_note", "fit"],
        properties: {
          name: { type: "string" },
          why: { type: "string" },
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

type Answer = {
  reply: string;
  understood?: Record<string, string | number | null>;
  picks: {
    name: string;
    why: string;
    source: string;
    poi_id: string | null;
    lat: number;
    lng: number;
    category: string;
    cost_pp: number | null;
    cost_note: string;
    fit: string;
  }[];
};

// What the app sends (app/src/lib/snapshot.ts).
type Snapshot = {
  now?: string;
  looking_at?: { neighborhood: string | null; lat: number; lng: number };
  been?: { name: string; neighborhood: string; category: string; score: number | null; comment?: string; lat: number; lng: number }[];
  list?: { name: string; neighborhood: string; category: string; lat: number; lng: number }[];
  friends?: { name: string; favorites: { name: string; neighborhood: string; score: number; lat: number; lng: number }[] }[];
};
type PoiRow = { id: string; name: string; category: string; kind?: string | null; lat: number; lng: number; distance_m: number };

const clean = (s: unknown, max = 80) => String(s ?? "").replace(/[\n|]+/g, " ").trim().slice(0, max);
const ll = (lat: number, lng: number) => `${lat.toFixed(4)},${lng.toFixed(4)}`;

/** The stable part of the snapshot, as compact lines (about half the tokens of the JSON). */
function mapText(s: Snapshot): string {
  const been = (s.been ?? []).slice(0, MAX_BEEN).map((b) =>
    [clean(b.name), clean(b.neighborhood, 40), b.category, b.score ?? "?", b.comment ? `"${clean(b.comment)}"` : "", ll(b.lat, b.lng)].join(" | ")
  );
  const list = (s.list ?? []).map((l) => [clean(l.name), clean(l.neighborhood, 40), l.category, ll(l.lat, l.lng)].join(" | "));
  const friends = (s.friends ?? []).map(
    (f) => `${clean(f.name, 30)}: ` + f.favorites.slice(0, 8).map((p) => `${clean(p.name)} (${clean(p.neighborhood, 40)}) ${p.score} @${ll(p.lat, p.lng)}`).join("; ")
  );
  return [
    "BEEN (name | neighborhood | category | their score | latest comment | lat,lng)",
    ...been,
    "",
    "THEIR LIST (name | neighborhood | category | lat,lng)",
    ...(list.length ? list : ["(empty)"]),
    "",
    "FRIENDS' FAVORITES (8+)",
    ...(friends.length ? friends : ["(none yet)"]),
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

  const client = req.headers.get("x-client-id") ?? req.headers.get("x-forwarded-for") ?? "anon";
  const { data: allowed } = await db.rpc("assistant_allow", { p_client: client.slice(0, 80), p_per_hour: PER_HOUR });
  if (allowed === false) return json({ error: "slow_down", message: "That's a lot of questions. Try again in a bit." }, 429);

  let body: { question?: string; snapshot?: Snapshot; history?: { role: "user" | "assistant"; text: string }[]; plus?: boolean };
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const question = (body.question ?? "").trim().slice(0, 500);
  if (!question) return json({ error: "bad_request", message: "Ask something." }, 400);
  const snap = body.snapshot ?? {};

  // Tools: lookups in our own NYC directory, answered in compact lines (id | name | category/kind | lat,lng | distance).
  const searchPlaces = betaTool({
    name: "search_places",
    description: "Find New York places by name (typo-tolerant), nearest to a point first.",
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
    description: "Places around a point, optionally one category or one kind (e.g. butcher, ramen via noodles, jazz), nearest first. Walkable is about 800m.",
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

  // Message order is cache order: the map snapshot first (its own cache entry, stable across
  // tool steps and follow-ups), then earlier turns, then the volatile time/place + question.
  const where = snap.looking_at
    ? `${snap.looking_at.neighborhood ?? "somewhere in NYC"} @${ll(snap.looking_at.lat, snap.looking_at.lng)}`
    : "unknown";
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: "user",
      content: [{ type: "text", text: `<map_snapshot>\n${mapText(snap)}\n</map_snapshot>`, cache_control: { type: "ephemeral" } }],
    },
  ];
  for (const h of (body.history ?? []).slice(-6)) {
    messages.push({ role: h.role, content: h.text.slice(0, 600) });
  }
  messages.push({ role: "user", content: `Now: ${clean(snap.now, 30) || "unknown"}. Map is looking at: ${where}.\n\n${question}` });

  const plus = body.plus === true;
  // Places+: live web search for menus and prices, kept to a few lookups per question.
  const webSearch = {
    type: "web_search_20250305",
    name: "web_search",
    max_uses: 4,
    user_location: { type: "approximate", city: "New York", region: "New York", country: "US", timezone: "America/New_York" },
  } as const;

  const anthropic = new Anthropic();
  const usage = { steps: 0, input: 0, cache_write: 0, cache_read: 0, output: 0 };
  try {
    const runner = anthropic.beta.messages.toolRunner({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      max_iterations: plus ? 7 : 4,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      // Static prefix (tools + system) is one cache entry; the automatic breakpoint caches the
      // growing tool-loop tail between steps.
      system: [{ type: "text", text: plus ? SYSTEM + PLUS : SYSTEM, cache_control: { type: "ephemeral" } }],
      cache_control: { type: "ephemeral" },
      // A pocket assistant should feel quick: low effort is plenty for picking places.
      // Planning (budget math, matching the request) gets a little more thought.
      output_config: { effort: plus ? "medium" : "low", format: { type: "json_schema", schema: ANSWER_SCHEMA } },
      // deno-lint-ignore no-explicit-any
      tools: plus ? [searchPlaces, placesNear, findNeighborhood, webSearch as any] : [searchPlaces, placesNear, findNeighborhood],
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
    console.log(JSON.stringify({ event: "assistant_usage", plus, ...usage }));
    if (!final) return json({ reply: "I lost my train of thought. Try asking again?", picks: [] }, 502);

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
      return json({ reply: "I lost my train of thought. Try asking again?", picks: [] }, 502);
    }
    // Keep only picks with real coordinates in the five boroughs.
    answer.picks = (answer.picks ?? [])
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat > 40.47 && p.lat < 40.92 && p.lng > -74.27 && p.lng < -73.68)
      .slice(0, 5);
    return json(answer);
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return json({ error: "busy", message: "Lots of people asking right now. Try again in a minute." }, 429);
    if (err instanceof Anthropic.APIError) {
      console.log(JSON.stringify({ event: "assistant_upstream", status: err.status, message: err.message.slice(0, 300) }));
      return json({ error: "upstream", message: "The assistant hit a snag. Try again." }, 502);
    }
    throw err;
  }
});
