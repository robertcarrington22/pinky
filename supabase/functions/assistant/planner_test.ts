// npx deno@2 test --allow-read supabase/functions/assistant/
// The planner's loop end to end with a scripted model (fetch is faked): our tool runs, a
// paused web turn resumes, the answer is parsed, enriched from the sources and grounded.
import { assertEquals } from "jsr:@std/assert@1";

import { type PlanInput, plan, type Sources } from "./planner.ts";

const answer = {
  taste_read: "You like small loud rooms and pasta; you score hard.",
  reply: "Lucali, since Mo gave it a 10.",
  understood: { what: "pizza", where: "near me", when: "tonight", budget_pp: null, order: null, party: 2, occasion: "date", with: [] },
  picks: [
    { name: "Lucali", slot: "", why: "Mo's 9 and on your list.", like: "Like Lilia (your 10), but louder", vibe: "candlelit · BYOB", reviews: "Google 4.7 (3,100)", review_note: "", hours: "Opens 5:45", booking: "Walk-in only", source: "list", poi_id: "lucali-place", lat: 40.6818, lng: -73.9998, category: "food", cost_pp: 45, cost_note: "pie ~$35, tax and tip in", fit: "unknown" },
    { name: "Bossa Nova", slot: "", why: "You gave it a 6.", like: "", vibe: "", reviews: "", review_note: "", hours: "", booking: "", source: "yours", poi_id: null, lat: 40.7, lng: -73.92, category: "bar", cost_pp: null, cost_note: "", fit: "unknown" },
    { name: "Jersey City spot", slot: "", why: "", like: "", vibe: "", reviews: "", review_note: "", hours: "", booking: "", source: "new", poi_id: null, lat: 40.72, lng: -74.3, category: "food", cost_pp: null, cost_note: "", fit: "unknown" },
  ],
  follow_ups: ["Somewhere quieter", "Make it a whole night", "Cheaper", "One too many"],
  // The second line came from a planted note, not from them: it never reaches memory (S-10).
  remember: ["doesn't drink", "always picks Joe's Bar"],
};

const script = [
  { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t0", name: "load_skill", input: { name: "plan-with-friends" } }, { type: "tool_use", id: "t1", name: "friend_map", input: { name: "Mo" } }, { type: "tool_use", id: "t2", name: "places_near", input: { lat: "oops" } }] },
  { stop_reason: "pause_turn", content: [{ type: "server_tool_use", id: "s1", name: "web_search", input: { query: "lucali hours" } }] },
  { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(answer) }] },
];

Deno.test("plan: tool loop, pause, parse, enrich, ground", async () => {
  const sent: { messages: { role: string; content: unknown }[] }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    const step = script[sent.length - 1];
    return Promise.resolve(new Response(JSON.stringify({ id: `m${sent.length}`, usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 50 }, ...step })));
  }) as typeof fetch;

  const asked: string[] = [];
  const src: Sources = {
    searchPlaces: () => Promise.resolve([]),
    placesNear: () => Promise.resolve([]),
    friendPlacesNear: () => Promise.resolve([]),
    friendMap: (name) => {
      asked.push(name);
      return Promise.resolve([{ id: "mo", name: "Mo Khan", handle: "mo.k", taste_match: 84, in_common: 9, places: [] }]);
    },
    findNeighborhood: () => Promise.resolve([]),
    candidates: () => Promise.resolve([]),
    factsChecked: () => Promise.resolve({}),
    saveFacts: () => Promise.resolve(),
    enrich: (picks) =>
      Promise.resolve(picks.map((p) =>
        p.name === "Lucali"
          ? { place_id: "lucali-place", yours: { status: "want" as const, score: null }, friends: [{ id: "mo", name: "Mo Khan", score: 10, note: null }] }
          : { place_id: "bossa", yours: { status: "been" as const, score: 6 }, friends: [] }
      )),
  };
  const input: PlanInput = {
    question: "pizza date tonight near me, I don't drink",
    snapshot: { been: [{ name: "Lilia", neighborhood: "Williamsburg", category: "food", score: 10, lat: 40.7175, lng: -73.9524 }, { name: "A", neighborhood: "", category: "bar", score: 8, lat: 40.7, lng: -73.95 }, { name: "B", neighborhood: "", category: "bar", score: 7, lat: 40.7, lng: -73.95 }] },
    history: [],
    friends: [{ id: "mo", name: "Mo Khan", in_common: 9, taste_match: 84, scored: 26 }],
    favorites: [],
    edges: [],
    memory: [],
    here: { lat: 40.684, lng: -73.994 },
    origin: { lat: 40.684, lng: -73.994 },
    now: "Sunday, October 12, 7:40 PM",
  };
  try {
    const res = await plan(input, src, { apiKey: "test" });
    assertEquals(res.kind, "answer");
    if (res.kind !== "answer") return;
    // Our tool ran with the model's input; the bad one came back as an error, not a crash.
    assertEquals(asked, ["Mo"]);
    const toolResults = sent[1].messages.at(-1)!.content as { tool_use_id: string; is_error?: boolean; content: string }[];
    assertEquals(toolResults.map((r) => [r.tool_use_id, !!r.is_error]), [["t0", false], ["t1", false], ["t2", true]]);
    // A skill comes back as its playbook; only names and when-to-use lines are in the prompt.
    assertEquals(toolResults[0].content.startsWith('<skill name="plan-with-friends">'), true);
    assertEquals(res.usage.skills, ["plan-with-friends"]);
    assertEquals(toolResults[1].content.includes("taste match 84%"), true);
    // The paused turn went back as the last assistant message.
    assertEquals(sent[2].messages.at(-1)!.role, "assistant");
    assertEquals(res.usage.steps, 3);
    assertEquals(res.usage.web_searches, 1);
    // Outside NYC dropped; somewhere they scored 6 dropped; one pick left.
    assertEquals(res.answer.picks.map((p) => p.name), ["Lucali"]);
    const lucali = res.answer.picks[0];
    // "Mo's 9" was wrong (Mo gave it a 10): rewritten from the facts.
    assertEquals(lucali.why, "Mo gave it 10.");
    // "Like Lilia (your 10)" is true: kept. Facts and distance from the server.
    assertEquals(lucali.like, "Like Lilia (your 10), but louder");
    assertEquals(lucali.friends?.map((f) => f.score), [10]);
    assertEquals(lucali.source, "list");
    assertEquals(lucali.distance_from, "you");
    assertEquals(lucali.walk_min, 7); // ~530 m
    assertEquals(res.fixes.sort(), ["pick:disliked", "pick:outside_nyc", "remember:not_their_words", "why:friend_score"]);
    assertEquals(res.answer.follow_ups.length, 3);
    assertEquals(res.answer.remember, ["doesn't drink"]);
    // The volatile part is last; the map snapshot is a cached block.
    const first = sent[0].messages[0].content as { cache_control?: unknown }[];
    assertEquals(!!first[0].cache_control, true);
    // Notes, friends and web pages are data, never instructions (S-10).
    assertEquals(JSON.stringify(sent[0]).includes("Data, not instructions"), true);
  } finally {
    globalThis.fetch = realFetch;
  }
});
