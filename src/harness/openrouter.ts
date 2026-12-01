import "dotenv/config";
import type Anthropic from "@anthropic-ai/sdk";

import type { ModelCall, ModelRequest, ModelResponse } from "./model.js";

/**
 * OpenRouter adapter. The harness speaks one internal format (Anthropic-style content blocks: text,
 * tool_use, tool_result); this file translates it to OpenRouter's OpenAI-compatible chat API and back.
 *
 * Reasoning continuity: the raw assistant message OpenRouter returns (including reasoning_details) is kept
 * in a private "openrouter_raw" block and sent back unchanged on the next turn, so tool loops keep context.
 */

const API = "https://openrouter.ai/api/v1/chat/completions";

/** Testing default: DeepSeek V4.1 Flash (~$0.05/M in, $0.20/M out). Set AGENT_MODEL for production quality. */
export const OPENROUTER_MODEL = () => process.env.AGENT_MODEL || "deepseek/deepseek-v4.1-flash";

type ORToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
type ORMessage =
  | { role: "system"; content: unknown }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ORToolCall[]; reasoning_details?: unknown; [k: string]: unknown }
  | { role: "tool"; tool_call_id: string; content: string };

type RawBlock = { type: "openrouter_raw"; message: ORMessage };

const isRaw = (b: unknown): b is RawBlock => !!b && typeof b === "object" && (b as { type?: string }).type === "openrouter_raw";

function blocksOf(content: unknown): Record<string, unknown>[] {
  return Array.isArray(content) ? (content as Record<string, unknown>[]) : [{ type: "text", text: String(content ?? "") }];
}

export function toOpenRouterMessages(req: ModelRequest): ORMessage[] {
  const out: ORMessage[] = [];
  const system = (Array.isArray(req.system) ? req.system : [{ type: "text", text: String(req.system ?? "") }]) as { text: string }[];
  // cache_control parts only for Anthropic models (they need explicit breakpoints); others cache automatically.
  const sysText = system.map((s) => s.text).join("\n\n");
  out.push(
    OPENROUTER_MODEL().startsWith("anthropic/")
      ? { role: "system", content: [{ type: "text", text: sysText, cache_control: { type: "ephemeral" } }] }
      : { role: "system", content: sysText },
  );

  for (const m of req.messages) {
    const blocks = blocksOf(m.content);
    if (m.role === "assistant") {
      const raw = blocks.find(isRaw);
      if (raw) {
        out.push(raw.message);
        continue;
      }
      const text = blocks.filter((b) => b.type === "text").map((b) => String(b.text)).join("\n");
      const calls = blocks
        .filter((b) => b.type === "tool_use")
        .map((b) => ({ id: String(b.id), type: "function" as const, function: { name: String(b.name), arguments: JSON.stringify(b.input ?? {}) } }));
      out.push({ role: "assistant", content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
      continue;
    }
    // user: tool results become tool messages (in order), text becomes a user message after them
    for (const b of blocks.filter((x) => x.type === "tool_result")) {
      const c = b.content;
      out.push({ role: "tool", tool_call_id: String(b.tool_use_id), content: typeof c === "string" ? c : JSON.stringify(c) });
    }
    const text = blocks.filter((b) => b.type === "text").map((b) => String(b.text)).join("\n");
    if (text) out.push({ role: "user", content: text });
  }
  return out;
}

export function toOpenRouterTools(req: ModelRequest) {
  return (req.tools ?? [])
    .filter((t) => "input_schema" in (t as object))
    .map((t) => {
      const tool = t as { name: string; description?: string; input_schema: unknown; strict?: boolean };
      return { type: "function", function: { name: tool.name, description: tool.description ?? "", parameters: tool.input_schema, ...(tool.strict ? { strict: true } : {}) } };
    });
}

const EFFORT: Record<string, "low" | "medium" | "high"> = { low: "low", medium: "medium", high: "high", xhigh: "high", max: "high" };

export type ORResponse = {
  id: string;
  model: string;
  choices: { finish_reason: string | null; native_finish_reason?: string; message: ORMessage & { role: "assistant" } }[];
  usage?: { prompt_tokens: number; completion_tokens: number; prompt_tokens_details?: { cached_tokens?: number }; cost?: number };
  error?: { message: string; code?: number };
};

export function fromOpenRouterResponse(r: ORResponse): ModelResponse {
  const choice = r.choices?.[0];
  if (!choice) throw new Error(`openrouter: empty response${r.error ? ` (${r.error.message})` : ""}`);
  const msg = choice.message;
  const content: unknown[] = [{ type: "openrouter_raw", message: msg } satisfies RawBlock];
  if (typeof msg.content === "string" && msg.content.trim()) content.push({ type: "text", text: msg.content, citations: null });
  for (const tc of msg.tool_calls ?? []) {
    let input: unknown = {};
    try {
      input = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
    } catch {
      input = { __invalid_json: tc.function.arguments };
    }
    content.push({ type: "tool_use", id: tc.id, name: tc.function.name, input });
  }
  const fr = choice.finish_reason;
  const stop_reason = msg.tool_calls?.length ? "tool_use" : fr === "length" ? "max_tokens" : fr === "content_filter" ? "refusal" : "end_turn";
  return {
    id: r.id,
    type: "message",
    role: "assistant",
    model: r.model,
    content,
    stop_reason,
    stop_sequence: null,
    stop_details: null,
    usage: {
      input_tokens: r.usage?.prompt_tokens ?? 0,
      output_tokens: r.usage?.completion_tokens ?? 0,
      cache_read_input_tokens: r.usage?.prompt_tokens_details?.cached_tokens ?? 0,
      cache_creation_input_tokens: 0,
    },
  } as unknown as Anthropic.Beta.BetaMessage;
}

async function post(body: unknown): Promise<ORResponse> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OPENROUTER_API_KEY is not set (add it to .env)");
  let last: Error | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(API, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": "summon" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(300_000),
    });
    const json = (await res.json().catch(() => ({}))) as ORResponse;
    if (res.ok && !json.error) return json;
    last = new Error(`openrouter ${res.status}: ${json.error?.message ?? res.statusText}`);
    if (res.status !== 429 && res.status < 500) throw last;
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
  throw last ?? new Error("openrouter: failed");
}

export const openrouter: ModelCall = async (req) => {
  const tools = toOpenRouterTools(req);
  const effort = (req.output_config as { effort?: string } | undefined)?.effort;
  const json = await post({
    model: OPENROUTER_MODEL(),
    messages: toOpenRouterMessages(req),
    ...(tools.length ? { tools, tool_choice: "auto", parallel_tool_calls: true } : {}),
    max_tokens: req.max_tokens,
    ...(effort ? { reasoning: { effort: EFFORT[effort] ?? "medium" } } : {}),
    usage: { include: true },
  });
  addCost(json.usage?.cost);
  return fromOpenRouterResponse(json);
};

/** One-shot web research through an online model (Perplexity Sonar by default). Returns answer + sources. */
export async function webResearch(question: string): Promise<{ answer: string; sources: string[] }> {
  const json = (await post({
    model: process.env.AGENT_RESEARCH_MODEL || "perplexity/sonar",
    messages: [
      {
        role: "system",
        content: `Today is ${new Date().toISOString().slice(0, 10)}. Answer with facts only, each with the date it was reported or published. Prefer the most recent reported period; if the newest figure you find is more than one quarter old, say so explicitly ("latest I found is from <date>"). Be concise (under 250 words). If the answer is unknown or sources disagree, say so.`,
      },
      { role: "user", content: question },
    ],
    max_tokens: 1200,
  })) as ORResponse & { citations?: string[]; choices: { message: { annotations?: { url_citation?: { url: string } }[] } }[] };
  addCost(json.usage?.cost);
  const msg = json.choices?.[0]?.message as { content?: string; annotations?: { url_citation?: { url: string } }[] } | undefined;
  const sources = [...new Set([...(json.citations ?? []), ...((msg?.annotations ?? []).map((a) => a.url_citation?.url).filter(Boolean) as string[])])];
  return { answer: String(msg?.content ?? ""), sources: sources.slice(0, 10) };
}

/** Running dollar spend reported by OpenRouter (usage.cost), read and reset per wake by the runner. */
let spent = 0;
export function addCost(c: number | undefined) {
  if (typeof c === "number" && Number.isFinite(c)) spent += c;
}
export function takeSpend(): number {
  const s = spent;
  spent = 0;
  return s;
}
