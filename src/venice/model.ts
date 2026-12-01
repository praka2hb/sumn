import type { ModelCall } from "../harness/model.js";
import { addCost, fromOpenRouterResponse, toOpenRouterMessages, toOpenRouterTools, type ORResponse } from "../harness/openrouter.js";
import type { AgentSigner } from "../wallet/signer.js";
import { siweHeader, VENICE_API, veniceModelPrices } from "./client.js";

/**
 * Venice as the agent's brain, paid from the agent's own prepaid Venice balance (topped up via x402).
 * Same OpenAI-style wire format as OpenRouter, so the harness translation is shared.
 */

export const VENICE_MODEL = () => process.env.VENICE_MODEL || "deepseek-v4-flash";

type Fetch = typeof fetch;

async function veniceChat(signer: AgentSigner, body: Record<string, unknown>, fetchFn: Fetch): Promise<ORResponse & { venice_parameters?: { web_search_citations?: { url?: string }[] } }> {
  const url = `${VENICE_API()}/chat/completions`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sign-In-With-X": await siweHeader(signer, url) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(300_000),
    });
    const json = (await res.json().catch(() => ({}))) as ORResponse & { error?: { message?: string } | string };
    if (res.ok) return json;
    const msg = typeof json.error === "string" ? json.error : json.error?.message ?? res.statusText;
    if (res.status === 402) throw new VeniceOutOfCredits(msg);
    if (res.status !== 429 && res.status < 500) throw new Error(`venice ${res.status}: ${msg}`);
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
  throw new Error("venice: failed after retries");
}

export class VeniceOutOfCredits extends Error {
  constructor(msg: string) {
    super(`venice: out of credits (${msg}); top up via x402`);
  }
}

async function recordCost(model: string, usage: ORResponse["usage"], fetchFn: Fetch) {
  if (!usage) return;
  const prices: Record<string, { in: number; out: number }> = await veniceModelPrices(fetchFn).catch(() => ({}));
  const p = prices[model];
  if (p) addCost((usage.prompt_tokens * p.in + usage.completion_tokens * p.out) / 1e6);
}

export function veniceModel(signer: AgentSigner, fetchFn: Fetch = fetch): ModelCall {
  return async (req) => {
    const tools = toOpenRouterTools(req).map((t) => ({ ...t, function: { ...t.function, strict: undefined } })); // strict not supported
    const model = VENICE_MODEL();
    const json = await veniceChat(
      signer,
      {
        model,
        messages: toOpenRouterMessages(req),
        ...(tools.length ? { tools, tool_choice: "auto" } : {}),
        max_tokens: req.max_tokens,
        venice_parameters: { include_venice_system_prompt: false },
      },
      fetchFn,
    );
    await recordCost(model, json.usage, fetchFn);
    return fromOpenRouterResponse(json);
  };
}

/** Web research through Venice's built-in web search, paid from the same balance. */
export function veniceResearch(signer: AgentSigner, fetchFn: Fetch = fetch) {
  return async (question: string): Promise<{ answer: string; sources: string[] }> => {
    const model = VENICE_MODEL();
    const json = await veniceChat(
      signer,
      {
        model,
        messages: [
          {
            role: "system",
            content: `Today is ${new Date().toISOString().slice(0, 10)}. Answer with facts only, each with the date it was reported. Prefer the most recent period; if the newest figure is more than a quarter old, say so. Under 250 words. Say when sources disagree or the answer is unknown.`,
          },
          { role: "user", content: question },
        ],
        max_tokens: 1200,
        venice_parameters: { include_venice_system_prompt: false, enable_web_search: "on", enable_web_citations: true },
      },
      fetchFn,
    );
    await recordCost(model, json.usage, fetchFn);
    const msg = json.choices?.[0]?.message as { content?: string } | undefined;
    const sources = (json.venice_parameters?.web_search_citations ?? []).map((c) => c.url).filter((u): u is string => !!u);
    return { answer: String(msg?.content ?? ""), sources: [...new Set(sources)].slice(0, 10) };
  };
}
