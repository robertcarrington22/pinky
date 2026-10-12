// A small Messages API client over fetch. Why not the SDK: since Oct 12, 2026 this project's
// edge-function deploys fail on any remote import (npm:, jsr:, esm.sh), even a one-line stub,
// while import-free functions deploy fine. So the function has no dependencies at all. If
// deploys with imports work again, `npm:@anthropic-ai/sdk` (toolRunner + betaTool) is the
// drop-in replacement for this file and the loop in planner.ts.

export type Block = { type: string; [k: string]: unknown };
export type MessageParam = { role: "user" | "assistant"; content: string | Block[] };
export type Message = {
  id: string;
  content: Block[];
  stop_reason: "end_turn" | "tool_use" | "pause_turn" | "max_tokens" | "refusal" | "stop_sequence" | null;
  usage: { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null };
};

/** An HTTP error from the API, with its status (429 = rate limited, 5xx = theirs). */
export class ClaudeError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const BETAS = ["server-side-fallback-2026-07-01"];

/** One request, with two retries on 429/5xx/network errors (what the SDK does by default). */
export async function createMessage(body: Record<string, unknown>, apiKey: string, timeoutMs = 120_000): Promise<Message> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 600 * 2 ** attempt + Math.random() * 300));
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-beta": BETAS.join(","),
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return (await res.json()) as Message;
      const text = await res.text();
      last = new ClaudeError(res.status, text.slice(0, 500));
      if (res.status !== 429 && res.status < 500) throw last;
    } catch (e) {
      if (e instanceof ClaudeError && e.status !== 429 && e.status < 500) throw e;
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}
