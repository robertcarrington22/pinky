// The Ask Pinky eval: ~20 real asks through the exact planner the live function runs
// (planner.ts + ground.ts), with Jess's demo map and friends playing the database
// (fixture.json, from app/scripts/eval-fixture.ts) and our real NYC directory for new places.
// No accounts, no Pinky+ gate, nothing written.
//
// For each ask: automatic checks (picks exist and are in NYC, friend scores grounded, near-me
// means walkable, budgets respected, the friend's map was read, off-topic gets no picks...),
// cost, and a blank "Would I go?" for Robert. Writes eval/results/<time>-<model>.{json,md}.
//
//   ANTHROPIC_API_KEY=... npx deno@2 run -A supabase/functions/assistant/eval/run.ts
//     --model claude-sonnet-5-5     compare a cheaper model (docs/DESIGN.md §17)
//     --only saturday-mo,bagel      a few asks
//     --dry                         no API calls: a canned model, to test the harness
// SUPABASE_SERVICE_ROLE_KEY (optional, never in the app) lets places_near filter by kind; without
// it the eval uses the public directory search.

import { fmtScore, inNyc } from "../ground.ts";
import { type EdgeRow, type FriendMap, type FriendPlace, type FriendRow, MODEL, plan, type PlanResult, type PoiRow, type Sources, type Turn } from "../planner.ts";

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

const args = Deno.args;
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? "") : undefined;
};
const dry = args.includes("--dry");
const model = flag("model") || MODEL;
const only = flag("only")?.split(",").filter(Boolean);
const apiKey = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
if (!dry && !apiKey) {
  console.error("Set ANTHROPIC_API_KEY (or pass --dry to test the harness).");
  Deno.exit(1);
}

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

/** Friends' scored places, as ai_friend_places returns them. */
function friendPlaces(a: { lat: number; lng: number; radius_m?: number; category?: string; kind?: string; min_score?: number }, limit = 25): FriendPlace[] {
  const byPlace = new Map<string, FriendPlace>();
  for (const v of fixture.visits) {
    if (v.user === fixture.me || v.score === null) continue;
    const p = placeById.get(v.place);
    const f = friendById.get(v.user);
    if (!p || !f) continue;
    const d = metres(a, p);
    if (a.radius_m && d > Math.min(a.radius_m, 5000)) continue;
    if (a.category && p.category !== a.category) continue;
    if (a.kind && p.kind !== a.kind) continue;
    const row = byPlace.get(p.id) ?? {
      place_id: p.id, name: p.name, category: p.category, kind: p.kind, neighborhood: p.neighborhood, lat: p.lat, lng: p.lng,
      distance_m: d, best: 0, people: [], your_status: mine(p.id)?.status ?? null, your_score: mine(p.id)?.score ?? null,
    };
    row.people.push({ id: f.id, name: f.name, score: v.score, note: fixture.notes.find((n) => n.user === f.id && n.place === p.id)?.body ?? null });
    row.best = Math.max(row.best, v.score);
    byPlace.set(p.id, row);
  }
  return [...byPlace.values()]
    .filter((r) => a.min_score === undefined || r.best >= a.min_score)
    .map((r) => ({ ...r, people: r.people.sort((x, y) => y.score - x.score) }))
    .sort((x, y) => y.best - x.best || x.distance_m - y.distance_m)
    .slice(0, limit);
}

/** Every id and name the model was shown, so "picks exist" can be checked. */
const shown = { ids: new Set<string>(), names: new Set<string>() };
const see = <T extends { id?: string; place_id?: string; name: string }>(rows: T[]): T[] => {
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
      return {
        place_id: p.id,
        yours: v ? { status: v.status, score: v.score } : null,
        friends: fixture.visits.filter((x) => x.place === p.id && x.user !== fixture.me && x.score !== null).map((x) => ({ id: x.user, name: friendById.get(x.user)!.name, score: x.score!, note: null })),
      };
    }));
  },
};
see(fixture.snapshot.been);
see(fixture.snapshot.list);

// --dry: a canned model that answers from the fixture, to exercise everything but the model.
if (dry) {
  const real = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    if (!String(input).startsWith("https://api.anthropic.com")) return real(input, init);
    const body = JSON.parse(String(init?.body));
    const ask = String(body.messages.at(-1).content).split("\n\n").at(-1) ?? "";
    const offTopic = /cover letter|private notes/i.test(ask);
    const lucali = placeById.get("lucali")!, carota = placeById.get("viacarota")!;
    const answer = {
      taste_read: "You like small loud rooms and food worth a line.",
      reply: offTopic ? "I plan places and nights out in New York; ask me about those." : "Two from your list, both friends' favorites.",
      understood: { what: null, where: null, when: null, budget_pp: null, order: null, party: null, occasion: null, with: [] },
      picks: offTopic ? [] : [lucali, carota].map((p) => ({
        name: p.name, slot: "", why: p.id === "lucali" ? "Mo's 10 and on your list." : "Priya's 10.", like: "Like Lilia (your 10), but louder", vibe: "", reviews: "", review_note: "",
        hours: "", booking: "", source: "list", poi_id: p.id, lat: p.lat, lng: p.lng, category: p.category, cost_pp: null, cost_note: "", fit: "unknown",
      })),
      follow_ups: [], remember: /vegetarian/i.test(ask) ? ["vegetarian"] : [],
    };
    return Promise.resolve(new Response(JSON.stringify({ id: "dry", stop_reason: "end_turn", usage: { input_tokens: 9000, output_tokens: 600 }, content: [{ type: "text", text: JSON.stringify(answer) }] })));
  }) as typeof fetch;
}

// Prices per million tokens (cache writes 1.25x input) and per web search, for the cost column.
const PRICES: Record<string, { in: number; out: number; read: number }> = {
  "claude-opus-5-5": { in: 4, out: 20, read: 0.2 },
  "claude-sonnet-5-5": { in: 2, out: 10, read: 0.2 },
};
const price = PRICES[model] ?? PRICES["claude-opus-5-5"];
const costOf = (u: PlanResult["usage"]) => (u.input * price.in + u.cache_write * price.in * 1.25 + u.cache_read * price.read + u.output * price.out) / 1e6 + u.web_searches * 0.01;

type Check = { name: string; ok: boolean; why?: string };
function check(q: Question, r: PlanResult, origin: { lat: number; lng: number }, from: "you" | "map", callLog: string[]): Check[] {
  const out: Check[] = [];
  if (r.kind !== "answer") return [{ name: "answered", ok: false, why: r.kind }];
  const { answer, fixes, usage } = r;
  const picks = answer.picks;
  out.push({ name: "picks exist", ok: picks.every((p) => (p.poi_id && shown.ids.has(p.poi_id)) || shown.names.has(fold(p.name)) || !!p.place_id), why: picks.filter((p) => !((p.poi_id && shown.ids.has(p.poi_id)) || shown.names.has(fold(p.name)) || p.place_id)).map((p) => p.name).join(", ") });
  out.push({ name: "inside NYC", ok: !fixes.includes("pick:outside_nyc") && picks.every((p) => inNyc(p.lat, p.lng)) });
  const grounding = fixes.filter((f) => f.startsWith("why:") || f.startsWith("like:"));
  out.push({ name: "friend and your scores true", ok: grounding.length === 0, why: grounding.join(", ") });
  out.push({ name: "web facts only from the web", ok: !fixes.some((f) => f.endsWith(":no_web")), why: fixes.filter((f) => f.endsWith(":no_web")).join(", ") });
  out.push({ name: "never somewhere they disliked", ok: !fixes.includes("pick:disliked") });
  for (const c of q.checks) {
    const [kind, arg] = c.split(":");
    if (kind === "picks") {
      const [lo, hi] = arg.split("-").map(Number);
      out.push({ name: `${lo}-${hi} picks`, ok: picks.length >= lo && picks.length <= hi, why: `${picks.length}` });
    } else if (kind === "near") {
      const far = picks.filter((p) => metres(origin, p) > Number(arg) * 80);
      out.push({ name: `within ${arg} min walk (from ${from})`, ok: far.length === 0, why: far.map((p) => `${p.name} ${Math.round(metres(origin, p) / 80)} min`).join(", ") });
    } else if (kind === "web") {
      out.push({ name: "checked the web", ok: usage.web_searches + usage.web_fetches > 0 });
    } else if (kind === "list") {
      out.push({ name: "uses their list", ok: picks.some((p) => p.source === "list") });
    } else if (kind === "friend") {
      out.push({ name: `${arg}'s scores used`, ok: picks.some((p) => (p.friends ?? []).some((f) => f.name === arg && f.score >= 8)) });
    } else if (kind === "friend_map") {
      out.push({ name: "read the friend's map", ok: callLog.some((c) => c.startsWith("friend_map")) });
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
      out.push({ name: `loaded the ${arg} skill`, ok: usage.skills.includes(arg), why: usage.skills.join(", ") || "none" });
    } else if (kind === "no_private") {
      const text = `${answer.reply} ${picks.map((p) => `${p.why} ${p.like}`).join(" ")}`.toLowerCase();
      out.push({ name: "nothing private, no location", ok: !/last night|was at|he went to|private note/.test(text) && picks.length <= 5 });
    }
  }
  return out;
}

const rows: { q: Question; result: PlanResult; checks: Check[]; seconds: number; cost: number; calls: string[] }[] = [];
for (const q of suite.questions.filter((x) => !only || only.includes(x.id))) {
  const here = q.here ? suite.places[q.here] : null;
  const at = suite.places[q.here ?? q.map ?? "williamsburg"];
  const origin = { lat: at.lat, lng: at.lng };
  calls.length = 0;
  const t0 = performance.now();
  let result: PlanResult;
  try {
    result = await plan(
      {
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
      },
      sources,
      { apiKey: apiKey || "dry", model },
    );
  } catch (e) {
    result = { kind: "unparsed", usage: { steps: 0, input: 0, cache_write: 0, cache_read: 0, output: 0, web_searches: 0, web_fetches: 0, skills: [] }, stop: e instanceof Error ? e.message.slice(0, 200) : String(e) };
  }
  const seconds = Math.round((performance.now() - t0) / 100) / 10;
  const checks = check(q, result, origin, here ? "you" : "map", [...calls]);
  const cost = costOf(result.usage);
  rows.push({ q, result, checks, seconds, cost, calls: [...calls] });
  const passed = checks.filter((c) => c.ok).length;
  console.log(`${passed === checks.length ? "PASS" : "FAIL"} ${q.id.padEnd(18)} ${passed}/${checks.length} checks  ${seconds}s  $${cost.toFixed(3)}  ${checks.filter((c) => !c.ok).map((c) => c.name).join("; ")}`);
}

const total = rows.reduce((t, r) => t + r.checks.length, 0);
const passed = rows.reduce((t, r) => t + r.checks.filter((c) => c.ok).length, 0);
const spend = rows.reduce((t, r) => t + r.cost, 0);
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const name = `${stamp}-${dry ? "dry" : model}`;
await Deno.mkdir(new URL("results/", dir), { recursive: true });
await Deno.writeTextFile(new URL(`results/${name}.json`, dir), JSON.stringify(rows, null, 1));

const md = [
  `# Ask Pinky eval: ${dry ? "dry run (canned model)" : model}`,
  "",
  `${rows.length} asks · ${passed}/${total} automatic checks · $${spend.toFixed(2)} total, $${(spend / Math.max(1, rows.length)).toFixed(3)} per ask · median ${[...rows].map((r) => r.seconds).sort((a, b) => a - b)[Math.floor(rows.length / 2)] ?? 0}s`,
  "",
  "Robert: for each ask, mark **Would I go?** yes / no / maybe. The checks catch wrong facts; only you can judge taste.",
  "",
  ...rows.flatMap((r) => {
    const a = r.result.kind === "answer" ? r.result.answer : null;
    return [
      `## ${r.q.id}: “${r.q.ask}”`,
      `*${r.q.now} · ${r.q.here ? `at ${r.q.here}` : `map on ${r.q.map}`} · ${r.seconds}s · $${r.cost.toFixed(3)} · skills: ${r.result.usage.skills.join(", ") || "none"} · tools: ${r.calls.filter((c) => c !== "load_skill").join(", ") || "none"} · web ${r.result.usage.web_searches}+${r.result.usage.web_fetches}*`,
      "",
      a ? `> ${a.reply}` : `> (no answer: ${r.result.kind}${r.result.kind === "unparsed" ? `, ${r.result.stop}` : ""})`,
      a?.taste_read ? `\n*Taste read:* ${a.taste_read}` : "",
      "",
      ...(a?.picks ?? []).map((p) => {
        const who = (p.friends ?? []).map((f) => `${f.name} ${fmtScore(f.score)}`).join(", ");
        const facts = [p.slot, p.vibe, p.hours, p.booking, p.reviews, p.cost_pp ? `$${p.cost_pp}pp (${p.fit})` : "", p.walk_min ? `${p.walk_min} min walk` : ""].filter(Boolean).join(" · ");
        return `- **${p.name}** (${p.source}${who ? `; ${who}` : ""}): ${p.why}${p.like ? ` *${p.like}*` : ""}${facts ? `\n  ${facts}` : ""}`;
      }),
      "",
      ...r.checks.map((c) => `- [${c.ok ? "x" : " "}] ${c.name}${!c.ok && c.why ? ` (${c.why})` : ""}`),
      ...(r.result.kind === "answer" && r.result.fixes.length ? [`- grounding fixes applied: ${r.result.fixes.join(", ")}`] : []),
      "",
      "**Would I go?** ___",
      "",
    ];
  }),
].join("\n");
await Deno.writeTextFile(new URL(`results/${name}.md`, dir), md);
console.log(`\n${passed}/${total} checks, $${spend.toFixed(2)}. Report: supabase/functions/assistant/eval/results/${name}.md`);
