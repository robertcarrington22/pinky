// Research one place into place_facts: weekly hours, typical price per person, booking, the
// room, what it's known for, who it's good for. Paid once per place and reused by every user's
// fast path until it's due again (FRESH_DAYS in fast.ts). Runs in the background after a full-
// planner answer (index.ts) and from the eval (eval/run.ts --research).
//
// Only what sources say, in our own words: no third-party ratings or review text is stored.

import { type Block, createMessage, type MessageParam } from "./claude.ts";
import type { Facts } from "./fast.ts";
import { type CallUsage } from "./llm.ts";

const DAY = { anyOf: [{ type: "array", items: { type: "array", items: { type: "string" } } }, { type: "null" }] };
export const FACTS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["found", "hours", "hours_note", "price_pp", "booking", "booking_note", "vibe", "known_for", "good_for", "closed", "sources"],
  properties: {
    found: { type: "boolean" },
    hours: {
      anyOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
          properties: { mon: DAY, tue: DAY, wed: DAY, thu: DAY, fri: DAY, sat: DAY, sun: DAY },
        },
        { type: "null" },
      ],
    },
    hours_note: { type: "string" },
    price_pp: { anyOf: [{ type: "integer" }, { type: "null" }] },
    booking: { anyOf: [{ type: "string", enum: ["walk_in", "reserve", "either"] }, { type: "null" }] },
    booking_note: { type: "string" },
    vibe: { type: "array", items: { type: "string" } },
    known_for: { type: "string" },
    good_for: { type: "array", items: { type: "string", enum: ["date", "groups", "solo", "work", "late", "brunch", "kids", "outdoor", "quiet", "cheap", "special"] } },
    closed: { type: "boolean" },
    sources: { type: "array", items: { type: "string" } },
  },
} as const;

const SYSTEM = `You research one place in New York for a planner app. Search the web (the place's own site, its booking page, its menu, recent reviews and listings) and report only what the sources say. Today's facts matter: hours change and places close.

- found: false if you can't find this place, or it's clearly a different business at that spot.
- hours: the regular weekly hours as 24-hour "HH:MM" pairs per day, e.g. {"mon": [], "tue": [["17:00","22:30"]], "fri": [["12:00","15:00"],["17:00","23:00"]]...}; [] for a day it's closed; a close at or before the open runs past midnight ("17:30","02:00"). null if no source gives hours.
- hours_note: anything that changes when to go, under 12 words ("Kitchen closes at 10", "Brunch weekends only"), or "".
- price_pp: what one person typically spends all-in in whole dollars: one main and one drink at dinner (a coffee and a pastry at a cafe, two drinks at a bar), times 1.29 for tax and tip. From menu prices you saw; null if none.
- booking: "reserve" (books ahead, often full), "walk_in" (no reservations), "either"; null if unknown. booking_note under 12 words ("Resy, opens 14 days out", "Name down, then wait at the bar").
- vibe: 2-4 short words about the room from descriptions or photos ("candlelit", "counter seats", "loud", "tiny").
- known_for: under 20 words in your own words, what people go for ("hand-rolled pasta; a 40-minute wait by 7"). Never quote reviews or give ratings.
- good_for: only what sources support.
- closed: true only if a source says it closed for good.
- sources: the URLs you relied on.`;

export async function researchPlace(
  apiKey: string,
  model: string,
  place: { name: string; neighborhood?: string | null; address?: string | null; lat: number; lng: number },
): Promise<{ facts: (Omit<Facts, "checked_on"> & { found: boolean }) | null; usage: CallUsage }> {
  const t0 = Date.now();
  const modern = /claude-(opus|sonnet|fable)-5/.test(model);
  const messages: MessageParam[] = [{
    role: "user",
    content: `${place.name}${place.address ? `, ${place.address}` : ""}${place.neighborhood ? `, ${place.neighborhood}` : ""}, New York (near ${place.lat.toFixed(4)},${place.lng.toFixed(4)}).`,
  }];
  const usage: CallUsage = { model, input: 0, output: 0, cache_read: 0, cache_write: 0, ms: 0 };
  let content: Block[] = [];
  for (let step = 0; step < 4; step++) {
    const m = await createMessage(
      {
        model,
        max_tokens: 3000,
        system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
        output_config: { ...(modern ? { effort: "low" } : {}), format: { type: "json_schema", schema: FACTS_SCHEMA } },
        tools: [
          { type: modern ? "web_search_20260209" : "web_search_20250305", name: "web_search", max_uses: 3, user_location: { type: "approximate", city: "New York", region: "New York", country: "US", timezone: "America/New_York" } },
          { type: modern ? "web_fetch_20260209" : "web_fetch_20250910", name: "web_fetch", max_uses: 2, max_content_tokens: 5000 },
        ],
        messages,
      },
      apiKey,
    );
    usage.input += m.usage.input_tokens;
    usage.output += m.usage.output_tokens;
    usage.cache_read += m.usage.cache_read_input_tokens ?? 0;
    usage.cache_write += m.usage.cache_creation_input_tokens ?? 0;
    content = m.content;
    if (m.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: m.content });
  }
  usage.ms = Date.now() - t0;
  const text = content.filter((b) => b.type === "text").map((b) => String(b.text ?? "")).join("");
  try {
    const facts = JSON.parse(text);
    return { facts: facts.found ? facts : null, usage };
  } catch {
    return { facts: null, usage };
  }
}

/** Facts key for a place: its directory id when it has one, else its Pinky id. */
export function factsKey(p: { poi_id?: string | null; place_id?: string | null }): string | null {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (p.poi_id && !uuid.test(p.poi_id)) return `poi:${p.poi_id}`;
  const id = p.place_id ?? (p.poi_id && uuid.test(p.poi_id) ? p.poi_id : null);
  return id ? `place:${id}` : null;
}
