// Ask Places: the pocket assistant. The app sends a question plus a compact snapshot
// of your map (your places, list, friends' favorites, where you're looking, local
// time); Claude can look things up in our NYC places directory and answers with a
// short reply and a few picks the app puts on the map.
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
const PER_HOUR = 30;

const SYSTEM = `You are Places, a pocket guide to New York living inside someone's personal map app. They're fairly new to the city. They score places 0-10, keep comments about what they thought, keep a list of places they want to try, and follow a few friends.

Each request comes with a snapshot of their map: the places they've been (with scores, neighborhoods and their latest comment), their want-to-go list, friends' favorites, where their map is looking, and the local time. Treat the snapshot as the most important signal: their own high scores and comments tell you their taste, their list tells you what they already want, and friends' 9s and 10s are the best discoveries.

Answer like a friend who knows the city: specific, warm, brief. Recommend 2-5 places, usually mixing something from their list or a friend's favorite with at most one or two new finds. Use the tools to find real places and their exact locations; never invent a place, an address or a coordinate. Prefer independent spots over national chains. Keep it walkable when they ask for something nearby, and respect the time of day (no brunch spots at 11pm).

Return JSON only, matching the schema:
- reply: one to three sentences, under 60 words, no lists, no markdown.
- picks: each with name, a "why" under 18 words that sounds like a friend (reference their own scores, comments or a friend by name when it applies), source ("yours" = a place they've been, "list" = on their want-to-go list, "friend" = a friend's place, "new" = found with a tool), poi_id (from a tool result, else null), lat and lng (from the snapshot or a tool result), and category.
If the question isn't about places in New York, say what you can help with in the reply and return no picks.`;

const ANSWER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "picks"],
  properties: {
    reply: { type: "string" },
    picks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "why", "source", "poi_id", "lat", "lng", "category"],
        properties: {
          name: { type: "string" },
          why: { type: "string" },
          source: { type: "string", enum: ["yours", "list", "friend", "new"] },
          poi_id: { anyOf: [{ type: "string" }, { type: "null" }] },
          lat: { type: "number" },
          lng: { type: "number" },
          category: { type: "string", enum: [...CATEGORIES] },
        },
      },
    },
  },
} as const;

type Answer = {
  reply: string;
  picks: { name: string; why: string; source: string; poi_id: string | null; lat: number; lng: number; category: string }[];
};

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

  let body: { question?: string; snapshot?: unknown; history?: { role: "user" | "assistant"; text: string }[] };
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const question = (body.question ?? "").trim().slice(0, 500);
  if (!question) return json({ error: "bad_request", message: "Ask something." }, 400);
  const snapshot = JSON.stringify(body.snapshot ?? {}).slice(0, 60_000);

  // Tools: lookups in our own NYC directory. Results are short JSON the model can quote from.
  const searchPlaces = betaTool({
    name: "search_places",
    description: "Find New York places by name (typo-tolerant), nearest to a point first. Use for a specific place someone names.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Place name or part of it, e.g. 'lucali' or 'joe's pizza'" },
        lat: { type: "number" },
        lng: { type: "number" },
      },
      required: ["query", "lat", "lng"],
      additionalProperties: false,
    },
    run: async ({ query, lat, lng }) => {
      const { data, error } = await db.rpc("search_pois", { p_q: query, p_lat: lat, p_lng: lng, p_limit: 8 });
      return error ? `error: ${error.message}` : JSON.stringify(data ?? []);
    },
  });

  const placesNear = betaTool({
    name: "places_near",
    description:
      "List places around a point, optionally one category, nearest first. Use for 'coffee near me', 'a bar in Greenpoint'. Radius in meters (walkable is about 800).",
    inputSchema: {
      type: "object",
      properties: {
        lat: { type: "number" },
        lng: { type: "number" },
        category: { type: "string", enum: [...CATEGORIES] },
        radius_m: { type: "integer", description: "Search radius in meters, max 3000" },
      },
      required: ["lat", "lng"],
      additionalProperties: false,
    },
    run: async ({ lat, lng, category, radius_m }) => {
      const { data, error } = await db.rpc("pois_near", {
        p_lat: lat,
        p_lng: lng,
        p_category: category ?? null,
        p_radius_m: radius_m ?? 800,
        p_limit: 20,
      });
      return error ? `error: ${error.message}` : JSON.stringify(data ?? []);
    },
  });

  const findNeighborhood = betaTool({
    name: "find_neighborhood",
    description: "Look up a New York neighborhood by name ('bed stuy', 'LES') and get a point inside it to search around.",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
      additionalProperties: false,
    },
    run: async ({ name }) => {
      const { data, error } = await db.rpc("find_neighborhood", { p_name: name });
      return error ? `error: ${error.message}` : JSON.stringify(data ?? []);
    },
  });

  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const h of (body.history ?? []).slice(-6)) {
    messages.push({ role: h.role, content: h.text.slice(0, 2000) });
  }
  messages.push({ role: "user", content: `<map_snapshot>\n${snapshot}\n</map_snapshot>\n\n${question}` });

  const anthropic = new Anthropic();
  try {
    const final = await anthropic.beta.messages.toolRunner({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      max_iterations: 6,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      // A pocket assistant should feel quick: low effort is plenty for picking places.
      output_config: { effort: "low", format: { type: "json_schema", schema: ANSWER_SCHEMA } },
      tools: [searchPlaces, placesNear, findNeighborhood],
      messages,
    });

    if (final.stop_reason === "refusal") {
      return json({ reply: "I can't help with that one. Ask me about places in New York.", picks: [] });
    }
    const text = final.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")?.text ?? "";
    let answer: Answer;
    try {
      answer = JSON.parse(text);
    } catch {
      return json({ reply: "I lost my train of thought. Try asking again?", picks: [] }, 502);
    }
    // Keep only picks with real coordinates in the five boroughs.
    answer.picks = (answer.picks ?? [])
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat > 40.47 && p.lat < 40.92 && p.lng > -74.27 && p.lng < -73.68)
      .slice(0, 5);
    return json(answer);
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return json({ error: "busy", message: "Lots of people asking right now. Try again in a minute." }, 429);
    if (err instanceof Anthropic.APIError) return json({ error: "upstream", message: "The assistant hit a snag. Try again." }, 502);
    throw err;
  }
});
