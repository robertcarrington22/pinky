// npx deno@2 test --allow-read supabase/functions/assistant/
import { assert, assertEquals } from "jsr:@std/assert@1";

import { buildPick, type Candidate, clockFor, fastPlan, type Facts, type Intent, rankCandidates, route, sufficient } from "./fast.ts";
import { jsonCall } from "./llm.ts";
import type { FriendRow, PlanInput, Sources } from "./planner.ts";

const today = new Date("2026-10-12T20:00:00Z");
const intent = (over: Partial<Intent> = {}): Intent => ({
  type: "places", what: "dinner", category: "food", kind: null, where: { kind: "here", name: null },
  when: { day: "today", time: null, part: "evening" }, budget_pp: null, party: 2, occasion: "date", with: [], stops: 1,
  needs_web: false, needs_web_why: "", ...over,
});
const facts = (over: Partial<Facts> = {}): Facts => ({
  hours: { mon: [["17:00", "23:00"]], tue: [["17:00", "23:00"]] }, hours_note: null, price_pp: 55, booking: "reserve", booking_note: "Resy, 14 days out",
  vibe: ["candlelit", "loud"], known_for: "hand-rolled pasta", good_for: ["date"], closed: false, sources: ["https://example.com"], checked_on: "2026-10-01", ...over,
});
const cand = (key: string, over: Partial<Candidate> = {}): Candidate => ({
  key, place_id: key.replace("place:", ""), poi_id: null, name: key, category: "food", kind: null, neighborhood: "Williamsburg",
  lat: 40.715, lng: -73.96, distance_m: 400, your_status: null, your_score: null, friends: [], community_score: null, community_n: null, facts: null, ...over,
});
const FRIENDS: FriendRow[] = [{ id: "mo", name: "Mo", in_common: 19, taste_match: 84, scored: 26 }, { id: "sam", name: "Sam", in_common: 8, taste_match: 52, scored: 16 }];
const monday730 = { dow: 1, minutes: 19 * 60 + 30 };

Deno.test("route: the fast path only takes what it can do well", () => {
  assertEquals(route(intent()).path, "fast");
  assertEquals(route(intent({ type: "events" })).path, "full");
  assertEquals(route(intent({ type: "explore" })).path, "full");
  assertEquals(route(intent({ needs_web: true, needs_web_why: "forecast" })), { path: "full", reason: "forecast" });
  assertEquals(route(intent({ type: "plan", stops: 4 })).path, "full");
  assertEquals(route(intent({ type: "offtopic" })).path, "offtopic");
});

Deno.test("clock: when the plan is for", () => {
  assertEquals(clockFor(intent(), monday730), { dow: 1, minutes: 19 * 60 + 30, timed: true });
  assertEquals(clockFor(intent({ when: { day: "saturday", time: null, part: "lunch" } }), monday730), { dow: 6, minutes: 12 * 60 + 30, timed: true });
  assertEquals(clockFor(intent({ when: { day: "tomorrow", time: "20:15", part: null } }), monday730), { dow: 2, minutes: 20 * 60 + 15, timed: true });
  assertEquals(clockFor(intent({ when: { day: null, time: null, part: null } }), monday730).timed, false);
});

Deno.test("ranking: vouched, open then, in budget, and never somewhere a friend coming along disliked", () => {
  const clock = { ...monday730, timed: true };
  const ranked = rankCandidates([
    cand("place:list", { your_status: "want", facts: facts() }),
    cand("place:mo9", { friends: [{ id: "mo", name: "Mo", score: 9, note: null }], facts: facts() }),
    cand("place:sam9", { friends: [{ id: "sam", name: "Sam", score: 9, note: null }], facts: facts() }),
    cand("place:closedMon", { your_status: "want", facts: facts({ hours: { mon: [] } }) }),
    cand("place:disliked", { your_status: "been", your_score: 5 }),
    cand("place:shut", { your_status: "want", facts: facts({ closed: true }) }),
    cand("place:pricey", { your_status: "want", facts: facts({ price_pp: 140 }) }),
    cand("place:moHates", { your_status: "want", friends: [{ id: "mo", name: "Mo", score: 4, note: null }] }),
  ], { friends: FRIENDS, intent: intent({ budget_pp: 80, with: ["Mo"] }), clock, walking: true, today });
  const keys = ranked.map((r) => r.key);
  // Mo's 9 (84% match, and he's coming) outranks Sam's 9 (52%); the list is strong too.
  assert(keys.indexOf("place:mo9") < keys.indexOf("place:sam9"));
  for (const gone of ["place:closedMon", "place:disliked", "place:shut", "place:pricey", "place:moHates"]) assert(!keys.includes(gone), gone);
});

Deno.test("ranking: places they have been only when they ask to go back", () => {
  const clock = { ...monday730, timed: true };
  const cands = [cand("place:fave", { your_status: "been", your_score: 9.5 }), cand("place:new", { friends: [{ id: "mo", name: "Mo", score: 9, note: null }] })];
  const fresh = rankCandidates(cands, { friends: FRIENDS, intent: intent(), clock, walking: true, today }).map((r) => r.key);
  assertEquals(fresh, ["place:new"]);
  const back = rankCandidates(cands, { friends: FRIENDS, intent: intent(), clock, walking: true, today, familiar: true }).map((r) => r.key);
  assert(back.includes("place:fave"));
});

Deno.test("sufficiency: hand off rather than settle", () => {
  const clock = { ...monday730, timed: true };
  const few = rankCandidates([cand("place:a", { your_status: "want" }), cand("place:b", { your_status: "want" })], { friends: FRIENDS, intent: intent(), clock, walking: true, today });
  assertEquals(sufficient(few, intent(), clock, today).ok, false);
  const unknownHours = rankCandidates(["a", "b", "c", "d", "e"].map((k) => cand(`place:${k}`, { your_status: "want" })), { friends: FRIENDS, intent: intent(), clock, walking: true, today });
  assertEquals(sufficient(unknownHours, intent(), clock, today).reason, "need hours for then");
  const known = rankCandidates(["a", "b", "c", "d"].map((k) => cand(`place:${k}`, { your_status: "want", facts: facts() })), { friends: FRIENDS, intent: intent(), clock, walking: true, today });
  assertEquals(sufficient(known, intent(), clock, today).ok, true);
  assertEquals(sufficient(known, intent({ budget_pp: 30 }), clock, today).reason, "need real prices for the budget");
});

Deno.test("a pick's facts come from our table, not the writer", () => {
  const c = { ...cand("place:lilia", { name: "Lilia", your_status: "want", community_score: 8.7, community_n: 14, facts: facts() }), strength: 3, open: true };
  const p = buildPick(c, { slot: "7:30 · dinner", why: "On your list.", like: "" }, { intent: intent({ budget_pp: 60 }), clock: { ...monday730, timed: true }, origin: { lat: 40.715, lng: -73.96 }, here: { lat: 40.715, lng: -73.96 }, today });
  assertEquals([p.hours, p.booking, p.cost_pp, p.fit, p.reviews, p.vibe, p.source], ["Open till 11pm", "Book ahead; Resy, 14 days out", 55, "around", "Pinky 8.7 (14 scores)", "candlelit · loud", "list"]);
  // Stale facts are not shown.
  const old = buildPick({ ...c, facts: facts({ checked_on: "2026-06-01" }) }, { slot: "", why: "", like: "" }, { intent: intent(), clock: { ...monday730, timed: true }, origin: { lat: 40.715, lng: -73.96 }, here: null, today });
  assertEquals([old.hours, old.cost_pp, old.distance_from], ["", null, "map"]);
});

Deno.test("fast plan end to end: reads, ranks, writes, checks; hands off when the writer won't settle", async () => {
  const real = globalThis.fetch;
  let writer: Record<string, unknown> = {};
  globalThis.fetch = ((_: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const isIntent = String(body.system[0].text).startsWith("You read");
    const out = isIntent ? intent({ when: { day: null, time: null, part: null } }) : writer;
    return Promise.resolve(new Response(JSON.stringify({ id: "m", stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: "text", text: JSON.stringify(out) }] })));
  }) as typeof fetch;
  const src = {
    candidates: () => Promise.resolve(["a", "b", "c", "d", "e"].map((k) => cand(`place:${k}`, { name: k.toUpperCase(), your_status: "want", friends: [{ id: "mo", name: "Mo", score: 10, note: null }] }))),
    findNeighborhood: () => Promise.resolve([]),
  } as unknown as Sources;
  const input: PlanInput = {
    question: "dinner near me", snapshot: { been: [] }, history: [], friends: FRIENDS, favorites: [], edges: [], memory: [],
    here: { lat: 40.715, lng: -73.96 }, origin: { lat: 40.715, lng: -73.96 }, now: "Monday, October 12, 4:00 PM",
  };
  const ref = { provider: "anthropic", model: "claude-haiku-4-5", apiKey: "k" };
  try {
    // "loves Joe's Bar" could only have come from a planted note or fact: not their words (S-10).
    writer = { escalate: false, escalate_reason: "", taste_read: "x", reply: "Two.", follow_ups: [], remember: ["loves Joe's Bar"], picks: [
      { key: "place:a", slot: "", why: "Mo's 9 and on your list.", like: "" }, // Mo gave it a 10: rewritten
      { key: "place:zzz", slot: "", why: "Invented.", like: "" }, // not a candidate: dropped
      { key: "place:b", slot: "", why: "On your list.", like: "" },
    ] };
    const r = await fastPlan(input, src, { intentModel: ref, writerModel: ref, now: today, clock: { dow: 1, minutes: 16 * 60 } });
    assertEquals(r.kind, "answer");
    if (r.kind !== "answer") return;
    assertEquals(r.answer.picks.map((p) => p.name), ["A", "B"]);
    assertEquals(r.answer.picks[0].why, "Mo gave it 10.");
    assert(r.fixes.includes("pick:not_a_candidate") && r.fixes.includes("why:friend_score"));
    assertEquals(r.answer.taste_read, ""); // fewer than 3 scored places
    assertEquals(r.stages.map((s) => s.stage), ["intent", "candidates", "writer"]);
    assertEquals(r.answer.remember, []);
    assert(r.fixes.includes("remember:not_their_words"));

    writer = { escalate: true, escalate_reason: "nothing quiet enough", taste_read: "", reply: "", follow_ups: [], remember: [], picks: [] };
    const h = await fastPlan(input, src, { intentModel: ref, writerModel: ref, now: today, clock: { dow: 1, minutes: 16 * 60 } });
    assertEquals(h.kind === "escalate" && h.reason, "nothing quiet enough");
  } finally {
    globalThis.fetch = real;
  }
});

Deno.test("open-model hosts: schema output, falling back to JSON mode", async () => {
  const real = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = ((url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    seen.push(`${url} ${body.response_format.type} ${body.reasoning_effort ?? ""}`.trim());
    if (body.response_format.type === "json_schema") return Promise.resolve(new Response("schema not supported", { status: 400 }));
    return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: '```json\n{"ok": true}\n```' } }], usage: { prompt_tokens: 100, completion_tokens: 7, prompt_tokens_details: { cached_tokens: 40 } } })));
  }) as typeof fetch;
  try {
    const { data, usage } = await jsonCall<{ ok: boolean }>({ provider: "groq", model: "openai/gpt-oss-120b", baseUrl: "https://api.groq.com/openai/v1", apiKey: "k" }, { system: "s", user: "u", schema: { type: "object" }, maxTokens: 50, name: "t" });
    assertEquals(data, { ok: true });
    assertEquals([usage.input, usage.cache_read, usage.output, usage.model], [60, 40, 7, "groq:openai/gpt-oss-120b"]);
    assertEquals(seen, ["https://api.groq.com/openai/v1/chat/completions json_schema low", "https://api.groq.com/openai/v1/chat/completions json_object low"]);
  } finally {
    globalThis.fetch = real;
  }
});
