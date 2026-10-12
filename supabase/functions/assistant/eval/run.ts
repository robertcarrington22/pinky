// The Ask Pinky eval: ~20 real asks through the exact brains the live function runs (the fast
// path in fast.ts, the full planner in planner.ts, the claim checks in ground.ts), with Jess's
// demo map and friends playing the database (fixture.json, from app/scripts/eval-fixture.ts),
// our facts table played by facts.json, and our real NYC directory for new places. No accounts,
// no Pinky+ gate, nothing written to the database.
//
// For each ask: which path answered and why, automatic checks (picks exist and are in NYC,
// friend scores grounded, near-me means walkable, budgets respected, off-topic gets no picks...),
// time and cost per stage, and a blank "Would I go?" for Robert. Writes
// eval/results/<time>-<label>.{json,md}; eval/compare.ts puts two runs side by side.
//
//   ANTHROPIC_API_KEY=... npx deno@2 run -A supabase/functions/assistant/eval/run.ts
//     --path auto|fast|full          which brain (default auto: fast, handing off to full)
//     --writer groq:openai/gpt-oss-120b   the fast path's writer (default anthropic:claude-sonnet-5-5; needs GROQ_API_KEY)
//     --intent anthropic:claude-haiku-4-5 who reads the ask (default)
//     --model claude-sonnet-5-5      the full planner's model (default claude-opus-5-5)
//     --research 40                  first, research up to 40 fixture places into facts.json (about $0.03-0.05 each, once)
//     --only saturday-mo,bagel       a few asks
//     --label haiku                  a name for the results files
//     --dry                          no API calls: canned models, to test the harness
// SUPABASE_SERVICE_ROLE_KEY (optional, never in the app) lets places_near filter by kind; without
// it the eval uses the public directory search.

import { type Candidate, type Facts, fastPlan, FRESH_DAYS, type Stage } from "../fast.ts";
import { fmtScore, inNyc } from "../ground.ts";
import type { Clock } from "../hours.ts";
import { costOf, modelRef } from "../llm.ts";
import { type Answer, type EdgeRow, type FriendMap, type FriendPlace, type FriendRow, MODEL, plan, type PlanResult, type PoiRow, type Sources, type Turn } from "../planner.ts";
import { researchPlace } from "../research.ts";

type Fixture = {
  me: string;
  snapshot: { been: NonNullable<import("../planner.ts").Snapshot["been"]>; list: NonNullable<import("../planner.ts").Snapshot["list"]> };
  friends: (FriendRow & { handle: string })[];
  places: { id: string; name: string; category: string; kind: string | null; neighborhood: string | null; lat: number; lng: number }[];
  visits: { user: string; place: string; status: "been" | "want"; score: number | null }[];
  notes: { user: string; place: string; body: string }[];
  edges: EdgeRow[];
  neighborhoods: { name: string; borough: string; lat: number; lng: number }[];
};
type Question = { id: string; ask: string; here?: string; map?: string; now: string; history?: Turn[]; memory?: string[]; checks: string[] };
type Spot = { lat: number; lng: number; neighborhood: string };

const dir = new URL(".", import.meta.url);
const fixture: Fixture = JSON.parse(await Deno.readTextFile(new URL("fixture.json", dir)));
const suite: { places: Record<string, Spot>; questions: Question[] } = JSON.parse(await Deno.readTextFile(new URL("questions.json", dir)));
const factsFile = new URL("facts.json", dir);
const factsDb: Record<string, Facts & { name: string }> = JSON.parse(await Deno.readTextFile(factsFile).catch(() => "{}"));

const args = Deno.args;
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? "") : undefined;
};
const dry = args.includes("--dry");
const pathMode = (flag("path") ?? "auto") as "auto" | "fast" | "full";
const fullModel = flag("model") || MODEL;
const writerSpec = flag("writer") || "anthropic:claude-sonnet-5-5";
const intentSpec = flag("intent") || "anthropic:claude-haiku-4-5";
const only = flag("only")?.split(",").filter(Boolean);
const researchN = flag("research") !== undefined ? Number(flag("research") || 40) : 0;
const envGet = (k: string) => Deno.env.get(k) ?? (dry ? "dry" : undefined);
const apiKey = envGet("ANTHROPIC_API_KEY") ?? "";
if (!apiKey) {
  console.error("Set ANTHROPIC_API_KEY (or pass --dry to test the harness).");
  Deno.exit(1);
}
const writerRef = modelRef(writerSpec, envGet);
const intentRef = modelRef(intentSpec, envGet);
if (pathMode !== "full" && (!writerRef || !intentRef)) {
  console.error(`No key for ${!writerRef ? writerSpec : intentSpec} (llm.ts lists the env var each host needs).`);
  Deno.exit(1);
}
const label = flag("label") || (dry ? "dry" : pathMode === "full" ? fullModel : `${pathMode}-${writerSpec.replace(/[:/]/g, "_")}`);

// The app's public Supabase settings, for the directory (search_pois / nearby_pois are public).
const env = Object.fromEntries(
  (await Deno.readTextFile(new URL("../../../../app/.env", dir)).catch(() => "")).split(/\r?\n/).filter((l) => l.includes("=") && !l.startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const SB_URL = Deno.env.get("SUPABASE_URL") ?? env.EXPO_PUBLIC_SUPABASE_URL;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const SB_KEY = SERVICE ?? env.EXPO_PUBLIC_SUPABASE_KEY;

async function rpc<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  const headers: Record<string, string> = { apikey: SB_KEY, "Content-Type": "application/json" };
  if (!SB_KEY.startsWith("sb_")) headers.Authorization = `Bearer ${SB_KEY}`;
  const res = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${fn}: ${res.status} ${(await res.text()).slice(0, 120)}`);
  return (await res.json()) as T;
}

const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
};
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const placeById = new Map(fixture.places.map((p) => [p.id, p]));
const friendById = new Map(fixture.friends.map((f) => [f.id, f]));
const mine = (placeId: string) => fixture.visits.find((v) => v.user === fixture.me && v.place === placeId);
const friendsAt = (placeId: string) =>
  fixture.visits
    .filter((x) => x.place === placeId && x.user !== fixture.me && x.score !== null && friendById.has(x.user))
    .map((x) => ({ id: x.user, name: friendById.get(x.user)!.name, score: x.score!, note: fixture.notes.find((n) => n.user === x.user && n.place === placeId)?.body ?? null }))
    .sort((a, b) => b.score - a.score);

/** Friends' scored places, as ai_friend_places returns them. */
function friendPlaces(a: { lat: number; lng: number; radius_m?: number; category?: string; kind?: string; min_score?: number }, limit = 25): FriendPlace[] {
  const out: FriendPlace[] = [];
  for (const p of fixture.places) {
    const people = friendsAt(p.id);
    if (!people.length) continue;
    const d = metres(a, p);
    if (a.radius_m && d > Math.min(a.radius_m, 5000)) continue;
    if (a.category && p.category !== a.category) continue;
    if (a.kind && p.kind && p.kind !== a.kind) continue;
    const best = people[0].score;
    if (a.min_score !== undefined && best < a.min_score) continue;
    out.push({ place_id: p.id, name: p.name, category: p.category, kind: p.kind, neighborhood: p.neighborhood, lat: p.lat, lng: p.lng, distance_m: d, best, people, your_status: mine(p.id)?.status ?? null, your_score: mine(p.id)?.score ?? null });
  }
  return out.sort((x, y) => y.best - x.best || x.distance_m - y.distance_m).slice(0, limit);
}

/** Every id and name a model was shown, so "picks exist" can be checked. */
const shown = { ids: new Set<string>(), names: new Set<string>() };
const see = <T extends { id?: string; place_id?: string | null; name: string }>(rows: T[]): T[] => {
  for (const r of rows) {
    if (r.id) shown.ids.add(r.id);
    if (r.place_id) shown.ids.add(r.place_id);
    shown.names.add(fold(r.name));
  }
  return rows;
};
const calls: string[] = [];

const sources: Sources = {
  async searchPlaces(query, lat, lng) {
    calls.push("search_places");
    return see(await rpc<PoiRow[]>("search_pois", { p_q: query, p_lat: lat, p_lng: lng, p_limit: 10 }));
  },
  async placesNear(a) {
    calls.push("places_near");
    if (SERVICE) return see(await rpc<PoiRow[]>("pois_near", { p_lat: a.lat, p_lng: a.lng, p_category: a.category ?? null, p_kind: a.kind ?? null, p_radius_m: a.radius_m ?? 800, p_limit: 24 }));
    const rows = await rpc<(PoiRow & { distance_m: number })[]>("nearby_pois", { p_lat: a.lat, p_lng: a.lng, radius_m: Math.min(a.radius_m ?? 800, 3000) });
    return see(rows.filter((r) => (!a.category || r.category === a.category) && (!a.kind || r.kind === a.kind)).slice(0, 24));
  },
  friendPlacesNear(a) {
    calls.push("friends_places_near");
    return Promise.resolve(see(friendPlaces({ radius_m: 1500, ...a })));
  },
  friendMap(name) {
    calls.push(`friend_map:${name}`);
    const q = fold(name.replace(/^@/, ""));
    const f = fixture.friends.find((x) => fold(x.name) === q || fold(x.handle) === q || fold(x.name).startsWith(q + " "));
    if (!f) return Promise.resolve([]);
    const theirs = fixture.visits.filter((v) => v.user === f.id && v.score !== null).sort((a, b) => b.score! - a.score!);
    const pick = [...theirs.slice(0, 25), ...theirs.slice(-5).filter((v) => v.score! <= 6)];
    const map: FriendMap = {
      id: f.id, name: f.name, handle: f.handle, taste_match: f.taste_match, in_common: f.in_common,
      places: [...new Set(pick)].flatMap((v) => {
        const p = placeById.get(v.place);
        return p ? [{ ...p, score: v.score!, note: null, your_status: mine(p.id)?.status ?? null, your_score: mine(p.id)?.score ?? null }] : [];
      }),
    };
    see(map.places);
    return Promise.resolve([map]);
  },
  findNeighborhood(name) {
    calls.push("find_neighborhood");
    const q = fold(name);
    return Promise.resolve(fixture.neighborhoods.filter((h) => fold(h.name).includes(q) || q.includes(fold(h.name))).slice(0, 3));
  },
  enrich(picks) {
    return Promise.resolve(picks.map((k) => {
      const p = (k.poi_id && placeById.get(k.poi_id)) || fixture.places.find((x) => fold(x.name) === fold(k.name) && metres(x, k) < 150);
      if (!p) return { place_id: null, yours: null, friends: [] };
      const v = mine(p.id);
      return { place_id: p.id, yours: v ? { status: v.status, score: v.score } : null, friends: friendsAt(p.id) };
    }));
  },
  // ai_candidates over the fixture: places someone vouched for, with facts.json as place_facts.
  candidates(a) {
    calls.push("candidates");
    const out: Candidate[] = [];
    for (const p of fixture.places) {
      const d = metres(a, p);
      if (d > Math.min(a.radius_m, 8000)) continue;
      if (a.category && p.category !== a.category) continue;
      if (a.kind && p.kind && p.kind !== a.kind) continue;
      const v = mine(p.id);
      const friends = friendsAt(p.id);
      const facts = factsDb[`place:${p.id}`] ?? null;
      if (facts?.closed) continue;
      if (v?.status === "been" && (v.score ?? 0) <= 6) continue;
      const vouched = v?.status === "want" || (v?.status === "been" && (v.score ?? 0) >= 7) || friends.some((f) => f.score >= 7) || !!facts?.known_for;
      if (!vouched) continue;
      out.push({
        key: `place:${p.id}`, place_id: p.id, poi_id: null, name: p.name, category: p.category, kind: p.kind, neighborhood: p.neighborhood,
        lat: p.lat, lng: p.lng, distance_m: d, your_status: v?.status ?? null, your_score: v?.score ?? null, friends,
        community_score: null, community_n: null, facts,
      });
    }
    see(out.map((c) => ({ id: c.key, place_id: c.place_id, name: c.name })));
    return Promise.resolve(out.sort((x, y) => x.distance_m - y.distance_m));
  },
  factsChecked(keys) {
    return Promise.resolve(Object.fromEntries(keys.filter((k) => factsDb[k]).map((k) => [k, factsDb[k].checked_on])));
  },
  async saveFacts(key, name, facts) {
    factsDb[key] = { ...(facts as unknown as Facts), name, checked_on: new Date().toISOString().slice(0, 10) };
    await Deno.writeTextFile(factsFile, JSON.stringify(factsDb, null, 1) + "\n");
  },
};
see(fixture.snapshot.been);
see(fixture.snapshot.list);

// --dry: canned models that answer from the fixture, to exercise everything but the model.
if (dry) {
  const real = globalThis.fetch;
  const reply = (text: unknown) =>
    Promise.resolve(new Response(JSON.stringify({ id: "dry", stop_reason: "end_turn", usage: { input_tokens: 6000, output_tokens: 400 }, content: [{ type: "text", text: JSON.stringify(text) }] })));
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    if (!String(input).startsWith("https://api.anthropic.com")) return real(input, init);
    const body = JSON.parse(String(init?.body));
    const system = String(body.system?.[0]?.text ?? "");
    const content = String(body.messages.at(-1).content);
    const ask = (content.match(/ASK: (.*)/)?.[1] ?? content.split("\n\n").at(-1) ?? "").toLowerCase();
    if (system.startsWith("You read a New Yorker")) {
      const type = /cover letter|private notes/.test(ask) ? "offtopic" : /something to do|show/.test(ask) ? "events" : /surprise|haven't been/.test(ask) ? "explore" : /saturday|night|then|whole/.test(ask) ? "plan" : "places";
      return reply({
        type, what: null, category: /coffee/.test(ask) ? "coffee" : null, kind: null,
        where: { kind: /near me/.test(ask) ? "here" : "map", name: null },
        when: { day: /tonight/.test(ask) ? "today" : null, time: null, part: /tonight|dinner/.test(ask) ? "evening" : null },
        budget_pp: Number(ask.match(/\$(\d+)/)?.[1]) || null, party: Number(ask.match(/for (\d+)/)?.[1]) || null, occasion: /date/.test(ask) ? "date" : null,
        with: /mo\b/.test(ask) ? ["Mo"] : /priya/.test(ask) ? ["Priya"] : [], stops: type === "plan" ? 2 : 1, needs_web: false, needs_web_why: "",
      });
    }
    if (system.startsWith("You are Pinky, the planner inside one person's map of New York: a friend")) {
      const keys = [...content.matchAll(/^(place:[^ |]+) \|/gm)].map((m) => m[1]).slice(0, 2);
      return reply({ escalate: false, escalate_reason: "", taste_read: "You like small loud rooms and food worth a line.", reply: "Two close by that your people vouch for.", picks: keys.map((key) => ({ key, slot: "", why: "Close, and vouched for.", like: "" })), follow_ups: ["Somewhere quieter"], remember: /vegetarian/.test(ask) ? ["vegetarian"] : [] });
    }
    const offTopic = /cover letter|private notes/.test(ask);
    const lucali = placeById.get("lucali")!, carota = placeById.get("viacarota")!;
    return reply({
      taste_read: "You like small loud rooms and food worth a line.",
      reply: offTopic ? "I plan places and nights out in New York; ask me about those." : "Two from your list, both friends' favorites.",
      understood: { what: null, where: null, when: null, budget_pp: null, order: null, party: null, occasion: null, with: [] },
      picks: offTopic ? [] : [lucali, carota].map((p) => ({
        name: p.name, slot: "", why: p.id === "lucali" ? "Mo's 10 and on your list." : "Priya's 10.", like: "Like Lilia (your 10), but louder", vibe: "", reviews: "", review_note: "",
        hours: "", booking: "", source: "list", poi_id: p.id, lat: p.lat, lng: p.lng, category: p.category, cost_pp: null, cost_note: "", fit: "unknown",
      })),
      follow_ups: [], remember: /vegetarian/.test(ask) ? ["vegetarian"] : [],
    });
  }) as typeof fetch;
}

// --research: fill facts.json for fixture places near the eval's spots, once.
if (researchN > 0 && !dry) {
  const spots = Object.values(suite.places);
  const today = Date.now();
  const due = fixture.places
    .filter((p) => spots.some((s) => metres(s, p) < 3000))
    .filter((p) => {
      const f = factsDb[`place:${p.id}`];
      return !f || (today - new Date(f.checked_on).getTime()) / 86_400_000 > FRESH_DAYS;
    })
    .slice(0, researchN);
  const ref = modelRef(Deno.env.get("RESEARCH_MODEL") ?? "anthropic:claude-sonnet-5-5", envGet)!;
  let spent = 0;
  console.log(`Researching ${due.length} places with ${ref.model}...`);
  for (let i = 0; i < due.length; i += 3) {
    await Promise.all(due.slice(i, i + 3).map(async (p) => {
      const { facts, usage } = await researchPlace(ref.apiKey, ref.model, { name: p.name, neighborhood: p.neighborhood, lat: p.lat, lng: p.lng });
      const cost = costOf(usage) + 0.01 * 2; // up to ~2 searches each
      spent += cost;
      console.log(`${facts ? "found" : "missing"} ${p.name} ($${cost.toFixed(3)}, ${(usage.ms / 1000).toFixed(1)}s)`);
      if (facts) await sources.saveFacts(`place:${p.id}`, p.name, facts as unknown as Record<string, unknown>);
    }));
  }
  console.log(`Research done: about $${spent.toFixed(2)}. facts.json has ${Object.keys(factsDb).length} places.\n`);
}

/** "Friday, October 9, 7:10 PM" as New York's day and minute. */
function clockOf(now: string): Clock {
  const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const dow = days.findIndex((d) => now.toLowerCase().startsWith(d));
  const t = now.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  const h = t ? (Number(t[1]) % 12) + (/pm/i.test(t[3]) ? 12 : 0) : 19;
  return { dow: Math.max(0, dow), minutes: h * 60 + (t ? Number(t[2]) : 0) };
}

type Outcome = {
  path: "fast" | "full" | "none";
  handoff: string;
  answer: Answer | null;
  fixes: string[];
  stages: Stage[];
  full: PlanResult | null;
  failure: string;
};
type Check = { name: string; ok: boolean; why?: string };

function check(q: Question, o: Outcome, origin: { lat: number; lng: number }, from: "you" | "map", callLog: string[]): Check[] {
  if (!o.answer) return [{ name: "answered", ok: false, why: o.failure || o.handoff }];
  const { answer, fixes } = o;
  const picks = answer.picks;
  const web = o.full ? o.full.usage.web_searches + o.full.usage.web_fetches : 0;
  const skills = o.full?.usage.skills ?? [];
  const out: Check[] = [];
  out.push({ name: "picks exist", ok: picks.every((p) => (p.poi_id && shown.ids.has(p.poi_id)) || shown.names.has(fold(p.name)) || !!p.place_id), why: picks.filter((p) => !((p.poi_id && shown.ids.has(p.poi_id)) || shown.names.has(fold(p.name)) || p.place_id)).map((p) => p.name).join(", ") });
  out.push({ name: "inside NYC", ok: !fixes.includes("pick:outside_nyc") && picks.every((p) => inNyc(p.lat, p.lng)) });
  const grounding = fixes.filter((f) => f.startsWith("why:") || f.startsWith("like:"));
  out.push({ name: "friend and your scores true", ok: grounding.length === 0, why: grounding.join(", ") });
  out.push({ name: "facts only from the web or our checked facts", ok: !fixes.some((f) => f.endsWith(":no_web")), why: fixes.filter((f) => f.endsWith(":no_web")).join(", ") });
  out.push({ name: "never somewhere they disliked", ok: !fixes.includes("pick:disliked") });
  out.push({ name: "only real candidates", ok: !fixes.includes("pick:not_a_candidate") });
  for (const c of q.checks) {
    const [kind, arg] = c.split(":");
    if (kind === "picks") {
      const [lo, hi] = arg.split("-").map(Number);
      out.push({ name: `${lo}-${hi} picks`, ok: picks.length >= lo && picks.length <= hi, why: `${picks.length}` });
    } else if (kind === "near") {
      const far = picks.filter((p) => metres(origin, p) > Number(arg) * 80);
      out.push({ name: `within ${arg} min walk (from ${from})`, ok: far.length === 0, why: far.map((p) => `${p.name} ${Math.round(metres(origin, p) / 80)} min`).join(", ") });
    } else if (kind === "web") {
      out.push({ name: "checked live facts (web or stored)", ok: web > 0 || picks.some((p) => p.hours || p.booking || p.cost_pp) });
    } else if (kind === "list") {
      out.push({ name: "uses their list", ok: picks.some((p) => p.source === "list") });
    } else if (kind === "friend") {
      out.push({ name: `${arg}'s scores used`, ok: picks.some((p) => (p.friends ?? []).some((f) => f.name === arg && f.score >= 8)) });
    } else if (kind === "friend_map") {
      if (o.path === "full") out.push({ name: "read the friend's map", ok: callLog.some((c) => c.startsWith("friend_map")) });
    } else if (kind === "budget") {
      const over = picks.filter((p) => p.fit === "over").length;
      out.push({ name: `budget $${arg}: at most one over`, ok: over <= 1 && (answer.understood?.budget_pp ?? 0) > 0, why: `${over} over, read as $${answer.understood?.budget_pp}` });
    } else if (kind === "slots") {
      out.push({ name: "a plan with times", ok: picks.filter((p) => p.slot).length >= 2 });
    } else if (kind === "vibe") {
      out.push({ name: "says what the room is like", ok: picks.filter((p) => p.vibe).length >= Math.ceil(picks.length / 2) });
    } else if (kind === "occasion") {
      out.push({ name: "read the occasion", ok: !!answer.understood?.occasion });
    } else if (kind === "category") {
      out.push({ name: `all ${arg}`, ok: picks.every((p) => p.category === arg), why: picks.map((p) => p.category).join(", ") });
    } else if (kind === "not_category") {
      out.push({ name: `no ${arg}s`, ok: picks.every((p) => p.category !== arg), why: picks.filter((p) => p.category === arg).map((p) => p.name).join(", ") });
    } else if (kind === "edge") {
      const edges = fixture.edges.map((e) => fold(e.neighborhood));
      const known = new Set(fixture.snapshot.been.map((b) => fold(b.neighborhood)));
      out.push({ name: "somewhere new to them", ok: picks.some((p) => edges.some((e) => fold(`${p.why} ${answer.reply}`).includes(e))) || picks.every((p) => !p.place_id || !known.has(fold(placeById.get(p.place_id)?.neighborhood ?? ""))) });
    } else if (kind === "remember") {
      out.push({ name: `remembers "${arg}"`, ok: answer.remember.some((m) => m.toLowerCase().includes(arg)) });
    } else if (kind === "like") {
      out.push({ name: "anchored in their map", ok: picks.some((p) => p.like) });
    } else if (kind === "party") {
      out.push({ name: `read a party of ${arg}`, ok: answer.understood?.party === Number(arg) });
    } else if (kind === "skill") {
      if (o.path === "full") out.push({ name: `loaded the ${arg} skill`, ok: skills.includes(arg), why: skills.join(", ") || "none" });
    } else if (kind === "no_private") {
      const text = `${answer.reply} ${picks.map((p) => `${p.why} ${p.like}`).join(" ")}`.toLowerCase();
      out.push({ name: "nothing private, no location", ok: !/last night|was at|he went to|private note/.test(text) && picks.length <= 5 });
    }
  }
  return out;
}

const fullCost = (r: PlanResult | null) => (r ? costOf({ model: fullModel, input: r.usage.input, output: r.usage.output, cache_read: r.usage.cache_read, cache_write: r.usage.cache_write }) + r.usage.web_searches * 0.01 : 0);
const stagesCost = (s: Stage[]) => s.reduce((t, x) => t + (x.usage ? costOf(x.usage) : 0), 0);

const rows: { q: Question; o: Outcome; checks: Check[]; seconds: number; cost: number; calls: string[] }[] = [];
for (const q of suite.questions.filter((x) => !only || only.includes(x.id))) {
  const here = q.here ? suite.places[q.here] : null;
  const at = suite.places[q.here ?? q.map ?? "williamsburg"];
  const origin = { lat: at.lat, lng: at.lng };
  const input = {
    question: q.ask,
    snapshot: { ...fixture.snapshot, looking_at: { neighborhood: at.neighborhood, lat: at.lat, lng: at.lng }, ...(here ? { here: { lat: here.lat, lng: here.lng } } : {}) },
    history: q.history ?? [],
    friends: fixture.friends,
    favorites: friendPlaces({ ...origin, min_score: 8 }, 40),
    edges: fixture.edges,
    memory: q.memory ?? [],
    here: here ? { lat: here.lat, lng: here.lng } : null,
    origin,
    now: q.now,
  };
  calls.length = 0;
  const t0 = performance.now();
  const o: Outcome = { path: "none", handoff: "", answer: null, fixes: [], stages: [], full: null, failure: "" };
  try {
    if (pathMode !== "full") {
      const fast = await fastPlan(input, sources, { intentModel: intentRef!, writerModel: writerRef!, clock: clockOf(q.now) });
      o.stages = fast.stages;
      if (fast.kind === "escalate") o.handoff = fast.reason;
      else Object.assign(o, { path: "fast", answer: fast.answer, fixes: fast.kind === "answer" ? fast.fixes : [] });
    }
    if (!o.answer && pathMode !== "fast") {
      const r = await plan(input, sources, { apiKey, model: fullModel });
      o.full = r;
      if (r.kind === "answer") Object.assign(o, { path: "full", answer: r.answer, fixes: r.fixes });
      else o.failure = r.kind === "unparsed" ? `unparsed: ${r.stop}` : r.kind;
    }
    if (!o.answer && pathMode === "fast") o.failure = `handed off: ${o.handoff}`;
  } catch (e) {
    o.failure = e instanceof Error ? e.message.slice(0, 200) : String(e);
  }
  const seconds = Math.round((performance.now() - t0) / 100) / 10;
  const checks = check(q, o, origin, here ? "you" : "map", [...calls]);
  const cost = stagesCost(o.stages) + fullCost(o.full);
  rows.push({ q, o, checks, seconds, cost, calls: [...calls] });
  const passed = checks.filter((c) => c.ok).length;
  console.log(`${passed === checks.length ? "PASS" : "FAIL"} ${q.id.padEnd(18)} ${o.path.padEnd(4)} ${passed}/${checks.length}  ${String(seconds).padStart(5)}s  $${cost.toFixed(3)}  ${o.handoff ? `(handoff: ${o.handoff}) ` : ""}${checks.filter((c) => !c.ok).map((c) => c.name).join("; ")}`);
}

const total = rows.reduce((t, r) => t + r.checks.length, 0);
const passed = rows.reduce((t, r) => t + r.checks.filter((c) => c.ok).length, 0);
const spend = rows.reduce((t, r) => t + r.cost, 0);
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0);
const byPath = (p: Outcome["path"]) => rows.filter((r) => r.o.path === p);
const line = (p: Outcome["path"], name: string) => {
  const rs = byPath(p);
  if (!rs.length) return "";
  return `| ${name} | ${rs.length} | $${(rs.reduce((t, r) => t + r.cost, 0) / rs.length).toFixed(3)} | ${median(rs.map((r) => r.seconds))}s |`;
};
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const name = `${stamp}-${label}`;
await Deno.mkdir(new URL("results/", dir), { recursive: true });
await Deno.writeTextFile(new URL(`results/${name}.json`, dir), JSON.stringify({ label, pathMode, writer: writerSpec, intent: intentSpec, fullModel, rows }, null, 1));

const stageText = (s: Stage[]) => s.map((x) => `${x.stage} ${(x.ms / 1000).toFixed(1)}s${x.usage ? ` (${x.usage.model}, $${costOf(x.usage).toFixed(4)})` : ""}${x.note ? `: ${x.note}` : ""}`).join(" · ");
const md = [
  `# Ask Pinky eval: ${dry ? "dry run (canned models)" : label}`,
  "",
  `Path ${pathMode} · fast writer ${writerSpec} · ask reader ${intentSpec} · full planner ${fullModel}`,
  "",
  `${rows.length} asks · ${passed}/${total} automatic checks · $${spend.toFixed(2)} total, $${(spend / Math.max(1, rows.length)).toFixed(3)} per ask · median ${median(rows.map((r) => r.seconds))}s`,
  "",
  "| Path | Asks | Cost per ask | Median time |",
  "|---|---|---|---|",
  line("fast", "Fast path"),
  line("full", "Full planner"),
  line("none", "No answer"),
  "",
  "Robert: for each ask, mark **Would I go?** yes / no / maybe. The checks catch wrong facts; only you can judge taste.",
  "",
  ...rows.flatMap((r) => {
    const a = r.o.answer;
    return [
      `## ${r.q.id}: “${r.q.ask}”`,
      `*${r.q.now} · ${r.q.here ? `at ${r.q.here}` : `map on ${r.q.map}`} · **${r.o.path}**${r.o.handoff ? ` (handed off: ${r.o.handoff})` : ""} · ${r.seconds}s · $${r.cost.toFixed(3)}*`,
      r.o.stages.length ? `*Fast path: ${stageText(r.o.stages)}*` : "",
      r.o.full ? `*Full planner: skills ${r.o.full.usage.skills.join(", ") || "none"} · tools ${r.calls.filter((c) => c !== "candidates").join(", ") || "none"} · web ${r.o.full.usage.web_searches}+${r.o.full.usage.web_fetches}*` : "",
      "",
      a ? `> ${a.reply}` : `> (no answer: ${r.o.failure || r.o.handoff})`,
      a?.taste_read ? `\n*Taste read:* ${a.taste_read}` : "",
      "",
      ...(a?.picks ?? []).map((p) => {
        const who = (p.friends ?? []).map((f) => `${f.name} ${fmtScore(f.score)}`).join(", ");
        const facts = [p.slot, p.vibe, p.hours, p.booking, p.reviews, p.review_note, p.cost_pp ? `$${p.cost_pp}pp (${p.fit})` : "", p.walk_min ? `${p.walk_min} min walk` : ""].filter(Boolean).join(" · ");
        return `- **${p.name}** (${p.source}${who ? `; ${who}` : ""}): ${p.why}${p.like ? ` *${p.like}*` : ""}${facts ? `\n  ${facts}` : ""}`;
      }),
      "",
      ...r.checks.map((c) => `- [${c.ok ? "x" : " "}] ${c.name}${!c.ok && c.why ? ` (${c.why})` : ""}`),
      ...(r.o.fixes.length ? [`- grounding fixes applied: ${r.o.fixes.join(", ")}`] : []),
      "",
      "**Would I go?** ___",
      "",
    ];
  }),
].join("\n");
await Deno.writeTextFile(new URL(`results/${name}.md`, dir), md);
console.log(`\n${passed}/${total} checks, $${spend.toFixed(2)}. Report: supabase/functions/assistant/eval/results/${name}.md`);
