// One structured-JSON call to whichever model a path uses, so the fast path's writer can be
// Claude (Haiku 4.5, Sonnet 5.5, Opus 5.5) or an open-weight model on an OpenAI-compatible host
// (Groq, DeepInfra, Together, Fireworks, OpenRouter), chosen by a spec like
// "anthropic:claude-haiku-4-5" or "groq:openai/gpt-oss-120b". Import-free (see claude.ts).
//
// Privacy: the writer sees the asker's map, friends' scores and shared notes. Only use an
// open-model host whose terms say it doesn't retain or train on API data (docs/DESIGN.md §18).

import { createMessage } from "./claude.ts";

export type ModelRef = { provider: string; model: string; baseUrl?: string; apiKey: string };
export type CallUsage = { model: string; input: number; output: number; cache_read: number; cache_write: number; ms: number };
export type JsonCall = { system: string; user: string; schema: Record<string, unknown>; maxTokens: number; name: string };

const OPENAI_HOSTS: Record<string, { baseUrl: string; keyEnv: string }> = {
  groq: { baseUrl: "https://api.groq.com/openai/v1", keyEnv: "GROQ_API_KEY" },
  deepinfra: { baseUrl: "https://api.deepinfra.com/v1/openai", keyEnv: "DEEPINFRA_API_KEY" },
  together: { baseUrl: "https://api.together.xyz/v1", keyEnv: "TOGETHER_API_KEY" },
  fireworks: { baseUrl: "https://api.fireworks.ai/inference/v1", keyEnv: "FIREWORKS_API_KEY" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", keyEnv: "OPENROUTER_API_KEY" },
};

/** "anthropic:claude-haiku-4-5", "groq:openai/gpt-oss-120b". null when the key isn't set. */
export function modelRef(spec: string, env: (k: string) => string | undefined): ModelRef | null {
  const i = spec.indexOf(":");
  const provider = i > 0 ? spec.slice(0, i) : "anthropic";
  const model = i > 0 ? spec.slice(i + 1) : spec;
  if (provider === "anthropic") {
    const apiKey = env("ANTHROPIC_API_KEY");
    return apiKey ? { provider, model, apiKey } : null;
  }
  const host = OPENAI_HOSTS[provider];
  const apiKey = host && env(host.keyEnv);
  return host && apiKey ? { provider, model, baseUrl: host.baseUrl, apiKey } : null;
}

/** Thinking effort fits Claude 5.x models; Haiku 4.5 takes none. */
const claudeEffort = (model: string) => (/claude-(opus|sonnet|fable)-5/.test(model) ? { effort: "low" } : {});

export async function jsonCall<T>(ref: ModelRef, call: JsonCall): Promise<{ data: T; usage: CallUsage }> {
  const t0 = Date.now();
  if (ref.provider === "anthropic") {
    const m = await createMessage(
      {
        model: ref.model,
        max_tokens: call.maxTokens,
        ...(/claude-(opus|sonnet)-5-5/.test(ref.model) ? { fallbacks: "default" } : {}),
        system: [{ type: "text", text: call.system, cache_control: { type: "ephemeral" } }],
        output_config: { ...claudeEffort(ref.model), format: { type: "json_schema", schema: call.schema } },
        messages: [{ role: "user", content: call.user }],
      },
      ref.apiKey,
      60_000,
    );
    if (m.stop_reason === "refusal") throw new Error("refusal");
    const text = m.content.filter((b) => b.type === "text").map((b) => String(b.text ?? "")).join("");
    return {
      data: JSON.parse(text) as T,
      usage: {
        model: ref.model,
        input: m.usage.input_tokens,
        output: m.usage.output_tokens,
        cache_read: m.usage.cache_read_input_tokens ?? 0,
        cache_write: m.usage.cache_creation_input_tokens ?? 0,
        ms: Date.now() - t0,
      },
    };
  }

  // OpenAI-compatible hosts: schema-constrained output where the host supports it, else JSON mode.
  const post = (responseFormat: Record<string, unknown>) =>
    fetch(`${ref.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ref.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: ref.model,
        max_tokens: call.maxTokens,
        temperature: 0.4,
        ...(/gpt-oss/.test(ref.model) ? { reasoning_effort: "low" } : {}),
        response_format: responseFormat,
        messages: [
          { role: "system", content: call.system },
          { role: "user", content: call.user },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
  let res = await post({ type: "json_schema", json_schema: { name: call.name, schema: call.schema, strict: true } });
  if (res.status === 400) {
    // Some hosts or models don't take a schema: ask for JSON and put the schema in the prompt.
    await res.text();
    res = await post({ type: "json_object" });
    call = { ...call, system: `${call.system}\n\nReply with JSON matching this schema:\n${JSON.stringify(call.schema)}` };
  }
  if (!res.ok) throw new Error(`${ref.provider} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } };
  const text = body.choices?.[0]?.message?.content ?? "";
  const cached = body.usage?.prompt_tokens_details?.cached_tokens ?? 0;
  return {
    data: JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as T,
    usage: { model: `${ref.provider}:${ref.model}`, input: (body.usage?.prompt_tokens ?? 0) - cached, output: body.usage?.completion_tokens ?? 0, cache_read: cached, cache_write: 0, ms: Date.now() - t0 },
  };
}

/** Prices per million tokens (input, output, cache read, cache write) and their sources, for logs and the eval. */
export const PRICES: Record<string, { in: number; out: number; read: number; write: number }> = {
  // platform.claude.com/docs/en/about-claude/pricing (Oct 12, 2026)
  "claude-opus-5-5": { in: 4, out: 20, read: 0.2, write: 5 },
  "claude-sonnet-5-5": { in: 2, out: 10, read: 0.1, write: 2.5 },
  "claude-haiku-4-5": { in: 1, out: 5, read: 0.1, write: 1.25 },
  // morphllm.com/llm-api-pricing (July 2026); check the host's page before relying on these
  "groq:openai/gpt-oss-120b": { in: 0.15, out: 0.6, read: 0.15, write: 0.15 },
  "deepinfra:openai/gpt-oss-120b": { in: 0.037, out: 0.17, read: 0.037, write: 0.037 },
  "together:openai/gpt-oss-120b": { in: 0.15, out: 0.6, read: 0.15, write: 0.15 },
};

export function costOf(u: Pick<CallUsage, "model" | "input" | "output" | "cache_read" | "cache_write">): number {
  const p = PRICES[u.model] ?? PRICES["claude-opus-5-5"];
  return (u.input * p.in + u.output * p.out + u.cache_read * p.read + u.cache_write * p.write) / 1e6;
}
