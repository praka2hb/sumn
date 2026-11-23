import assert from "node:assert/strict";
import { test } from "node:test";

import { fromOpenRouterResponse, toOpenRouterMessages } from "../src/harness/openrouter.js";
import type { ModelRequest } from "../src/harness/model.js";

test("OpenRouter response becomes tool_use blocks and keeps the raw message for the next turn", () => {
  const raw = {
    role: "assistant" as const,
    content: "Checking prices.",
    tool_calls: [{ id: "call_1", type: "function" as const, function: { name: "get_quotes", arguments: '{"tickers":["NVDA"]}' } }],
    reasoning_details: [{ type: "reasoning.encrypted", data: "abc" }],
  };
  const res = fromOpenRouterResponse({
    id: "gen_1",
    model: "anthropic/claude-opus-5.5",
    choices: [{ finish_reason: "tool_calls", message: raw }],
    usage: { prompt_tokens: 1000, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 800 } },
  });
  assert.equal(res.stop_reason, "tool_use");
  assert.equal(res.usage.cache_read_input_tokens, 800);
  const blocks = res.content as unknown as { type: string; name?: string; input?: unknown; text?: string }[];
  assert.equal(blocks[0].type, "openrouter_raw");
  assert.equal(blocks[1].text, "Checking prices.");
  assert.deepEqual(blocks[2], { type: "tool_use", id: "call_1", name: "get_quotes", input: { tickers: ["NVDA"] } });

  // Next request: raw assistant message is replayed unchanged (reasoning_details preserved), results become tool messages.
  const req = {
    max_tokens: 1000,
    system: [{ type: "text", text: "SYS" }],
    messages: [
      { role: "user", content: "brief" },
      { role: "assistant", content: res.content },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "call_1", content: '{"NVDA":{"usd":150}}' }] },
    ],
  } as unknown as ModelRequest;
  const msgs = toOpenRouterMessages(req);
  assert.equal(msgs[0].role, "system");
  assert.deepEqual(msgs[1], { role: "user", content: "brief" });
  assert.deepEqual(msgs[2], raw);
  assert.deepEqual(msgs[3], { role: "tool", tool_call_id: "call_1", content: '{"NVDA":{"usd":150}}' });
});

test("finish reasons map to the harness stop reasons", () => {
  const mk = (finish_reason: string, content = "x") =>
    fromOpenRouterResponse({ id: "g", model: "m", choices: [{ finish_reason, message: { role: "assistant", content } }] }).stop_reason;
  assert.equal(mk("stop"), "end_turn");
  assert.equal(mk("length"), "max_tokens");
  assert.equal(mk("content_filter"), "refusal");
});

test("invalid tool-call JSON is surfaced, not thrown", () => {
  const res = fromOpenRouterResponse({
    id: "g",
    model: "m",
    choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [{ id: "c", type: "function", function: { name: "trade", arguments: "{bad" } }] } }],
  });
  const tu = (res.content as unknown as { type: string; input: unknown }[]).find((b) => b.type === "tool_use");
  assert.deepEqual(tu?.input, { __invalid_json: "{bad" });
});
