import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import type Anthropic from "@anthropic-ai/sdk";

import { agentFromTemplate } from "../src/agent/templates.js";
import type { Agent } from "../src/agent/types.js";
import type { Price, PriceFn } from "../src/data/prices.js";
import { parseRss } from "../src/data/news.js";
import type { WakeContext } from "../src/harness/context.js";
import { gradeDue, marketMinutesBetween } from "../src/harness/grader.js";
import type { ModelCall, ModelRequest } from "../src/harness/model.js";
import { checkInCharacter } from "../src/harness/narrator.js";
import { radarSignal } from "../src/harness/radar.js";
import { agoraDigest } from "../src/harness/brief.js";
import { runWake } from "../src/harness/runner.js";
import { dueWake } from "../src/harness/scheduler.js";
import { agents, agora, calls, marks, narrator, posts, trades, useMemoryDb, wakes } from "../src/store/db.js";

// Mon 2026-11-23 10:30 New York (market open)
const OPEN_T = Date.parse("2026-11-23T15:30:00Z");
// Sun 2026-11-22 12:00 New York (closed)
const CLOSED_T = Date.parse("2026-11-22T17:00:00Z");

let prices: Record<string, number>;
const priceFn: PriceFn = async (t) => (prices[t.toUpperCase()] ? ({ ticker: t.toUpperCase(), usd: prices[t.toUpperCase()], at: OPEN_T, source: "kyber" } as Price) : null);

function deps(agent: Agent, now = OPEN_T, open = true): Omit<WakeContext, "wake" | "finished" | "events"> {
  return {
    agent,
    now: () => now,
    marketOpen: () => open,
    price: priceFn,
    news: async () => [{ id: "n_abc", source: "test", title: "Nvidia guides data-center revenue higher", url: "https://x", publishedAt: now - 3600_000, tickers: ["NVDA"] }],
    quote: async (side, ticker, amount) => {
      const px = prices[ticker];
      return side === "buy"
        ? { lossBps: 10, quotedAt: now, usdIn: amount, usdOut: amount * 0.999, qtyOut: (amount * 0.999) / px }
        : { lossBps: 10, quotedAt: now, usdIn: amount * px, usdOut: amount * px * 0.999, qtyOut: amount * px * 0.999 };
    },
    killSwitch: () => false,
    research: async (q) => ({ answer: `answer to: ${q}`, sources: ["https://example.com/a"] }),
    priceCheck: async () => ({ fresh: true, frozen: false, note: "ok" }),
  };
}

type Step = (req: ModelRequest) => Anthropic.Beta.BetaContentBlock[];
let nextId = 0;
const toolUse = (name: string, input: unknown): Anthropic.Beta.BetaContentBlock => ({ type: "tool_use", id: `tu_${++nextId}`, name, input }) as Anthropic.Beta.BetaContentBlock;
const text = (t: string): Anthropic.Beta.BetaContentBlock => ({ type: "text", text: t, citations: null }) as Anthropic.Beta.BetaContentBlock;

/** Scripted model: each step returns content blocks; stop_reason is tool_use when a block is a tool call. */
function fakeModel(steps: Step[]): ModelCall & { requests: ModelRequest[] } {
  const requests: ModelRequest[] = [];
  const fn = (async (req: ModelRequest) => {
    requests.push(structuredClone(req));
    const step = steps[requests.length - 1];
    const content = step ? step(req) : [text("done")];
    return {
      id: `msg_${requests.length}`,
      type: "message",
      role: "assistant",
      model: "fake",
      content,
      stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn",
      stop_sequence: null,
      stop_details: null,
      usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 50, cache_creation_input_tokens: 0 },
    } as unknown as Anthropic.Beta.BetaMessage;
  }) as ModelCall & { requests: ModelRequest[] };
  fn.requests = requests;
  return fn;
}

/** Pull a field out of the most recent tool_result in the request. */
function lastResult(req: ModelRequest): Record<string, unknown> {
  const last = req.messages[req.messages.length - 1];
  const blocks = Array.isArray(last.content) ? last.content : [];
  const r = [...blocks].reverse().find((b) => (b as { type: string }).type === "tool_result") as { content: string } | undefined;
  return r ? JSON.parse(r.content) : {};
}

const finish = (line: string, inCharacter: string | null = null) => toolUse("finish_wake", { summary: "done", page_line: line, in_character: inCharacter, evidence: "attributed" });

let agent: Agent;
beforeEach(() => {
  useMemoryDb();
  prices = { NVDA: 150, AMD: 120, AVGO: 300, MU: 100, MRVL: 80, INTC: 25, SKHY: 200, ANT: 50, SPCX: 200 };
  agent = agentFromTemplate("earnings-sniper");
  agents.save(agent);
});

test("a check-in opens a call, buys inside the guard, and publishes a plain line", async () => {
  const model = fakeModel([
    () => [toolUse("get_record", {})],
    () => [
      toolUse("open_call", {
        ticker: "NVDA",
        thesis: "Data-center demand keeps beating guidance.",
        evidence: [{ source: "n_abc", fact: "guides data-center revenue higher" }],
        by_when: "2026-12-15",
        wrong_if: "NVDA closes below $135.",
        size_pct: 20,
      }),
    ],
    (req) => [toolUse("trade", { action: "buy", ticker: "NVDA", usd: 150, fraction: null, call_id: lastResult(req).call_id, reason: "open the call" })],
    () => [finish("Opened a long NVDA call at $150 and bought $150 (paper).")],
  ]);
  const r = await runWake({ ...deps(agent), model }, "checkin", "regular check-in");
  assert.equal(r.wake.status, "done", r.wake.error);
  assert.equal(calls.open(agent.id).length, 1);
  const fills = trades.forAgent(agent.id).filter((t) => t.status === "filled");
  assert.equal(fills.length, 1);
  assert.equal(fills[0].ticker, "NVDA");
  assert.equal(r.line?.evidence, "observed", "a fill makes the line observed");
  assert.equal(narrator.forAgent(agent.id).length, 1);

  // System prompt is stable and cached; brief carries the volatile data.
  const req = model.requests[0];
  const sys = (req.system as { text: string; cache_control?: unknown }[])[0];
  assert.ok(sys.cache_control, "system prompt is cache-marked");
  assert.ok(sys.text.includes("Earnings Sniper") && !sys.text.includes("2026-11-23"), "no timestamp in the cached system prompt");
  assert.match(String(req.messages[0].content), /Why you woke: regular check-in/);
  assert.equal((req.output_config as { effort: string }).effort, "low");
  assert.ok((req.tools as { name: string; strict?: boolean }[]).every((t) => t.strict), "custom tools are strict");
});

test("the guard refuses a buy without an open call and when the market is closed", async () => {
  const model = fakeModel([
    () => [toolUse("trade", { action: "buy", ticker: "NVDA", usd: 50, fraction: null, call_id: null, reason: "yolo" })],
    () => [finish("Tried to buy NVDA without a call; refused.")],
  ]);
  const r = await runWake({ ...deps(agent), model }, "checkin", "test");
  assert.equal(r.wake.status, "done");
  assert.ok(r.toolCalls[0].isError);
  assert.match(trades.forAgent(agent.id)[0].reason ?? "", /no_open_call/);

  const closed = fakeModel([
    () => [toolUse("open_call", { ticker: "NVDA", thesis: "t", evidence: [{ source: "quote", fact: "f" }], by_when: "2026-12-01", wrong_if: "w", size_pct: 10 })],
    (req) => [toolUse("trade", { action: "buy", ticker: "NVDA", usd: 50, fraction: null, call_id: lastResult(req).call_id, reason: "r" })],
    () => [finish("Market closed; buy refused.")],
  ]);
  const r2 = await runWake({ ...deps(agent, OPEN_T, false), model: closed }, "signal", "test");
  assert.equal(r2.wake.status, "done");
  assert.match(trades.forAgent(agent.id)[0].reason ?? "", /market_closed/);
});

test("out-of-scope calls are refused", async () => {
  const model = fakeModel([
    () => [toolUse("open_call", { ticker: "TSLA", thesis: "t", evidence: [{ source: "q", fact: "f" }], by_when: "2026-12-01", wrong_if: "w", size_pct: 10 })],
    () => [finish("Tried TSLA; outside scope.")],
  ]);
  const r = await runWake({ ...deps(agent), model }, "checkin", "test");
  assert.ok(r.toolCalls[0].isError);
  assert.equal(calls.open(agent.id).length, 0);
});

test("a wake that never calls finish_wake is nudged once, then fails", async () => {
  const model = fakeModel([() => [text("I think I'll hold.")], () => [text("Still holding.")]]);
  const r = await runWake({ ...deps(agent), model }, "checkin", "test");
  assert.equal(r.wake.status, "failed");
  assert.match(r.wake.error ?? "", /finish_wake/);
  assert.equal(model.requests.length, 2);
  assert.match(String(model.requests[1].messages.at(-1)?.content), /finish_wake/);
});

test("study wakes get web tools and publish a study post", async () => {
  const model = fakeModel([
    () => [toolUse("web_research", { question: "Is HBM supply the AI bottleneck in 2027?" })],
    () => [toolUse("publish_post", { kind: "study", title: "Is HBM supply the bottleneck?", body: "Prior 60%...", data_json: JSON.stringify({ test: { claim: "MU beats", due: "2026-12-20" } }) })],
    () => [finish("Studied HBM supply; belief unchanged at 60%.")],
  ]);
  const r = await runWake({ ...deps(agent, CLOSED_T, false), model }, "study", "market closed: study one question");
  assert.equal(r.wake.status, "done");
  const names = (model.requests[0].tools as { name: string }[]).map((t) => t.name);
  assert.ok(names.includes("web_research"));
  assert.match(String(lastResult(model.requests[1]).answer), /HBM/);
  assert.ok(!names.includes("trade"), "studies cannot trade");
  assert.equal(posts.forAgent(agent.id, { kind: "study" }).length, 1);
});

test("persona lines publish only when they keep the ticker and number and avoid advice or living people", () => {
  const s = agentFromTemplate("socrates-ai");
  const plain = "Opened a long NVDA call at $150.";
  assert.deepEqual(checkInCharacter(s, plain, "Is a GPU not a question? I opened NVDA at 150, said the agora.", []), { ok: true });
  assert.equal(checkInCharacter(s, plain, "Even Elon would open NVDA at 150.", []).ok, false);
  assert.equal(checkInCharacter(s, plain, "You should buy NVDA at 150 now.", []).ok, false);
  assert.equal(checkInCharacter(s, plain, "The agora whispers of compute.", []).ok, false, "drops ticker and number");
  assert.equal(checkInCharacter(agent, plain, "anything", []).ok, false, "no persona");
});

test("scheduler: first research first, then check-ins in market hours and studies when closed", () => {
  assert.equal(dueWake(agent, OPEN_T)?.origin, "first_research");
  wakes.save({ id: "w1", agentId: agent.id, origin: "first_research", reason: "x", status: "done", startedAt: OPEN_T - 3 * 3600_000 });
  assert.equal(dueWake(agent, OPEN_T)?.origin, "checkin");
  wakes.save({ id: "w2", agentId: agent.id, origin: "checkin", reason: "x", status: "done", startedAt: OPEN_T - 5 * 60_000 });
  assert.notEqual(dueWake(agent, OPEN_T)?.origin, "checkin", "not again within 30 minutes");
  assert.equal(dueWake(agent, CLOSED_T)?.origin, "article", "weekend: article first");
  // Pre-market 08:45 New York Monday -> eyes on
  assert.equal(dueWake(agent, Date.parse("2026-11-23T13:45:00Z"))?.origin, "eyes_on");
  // A radar signal outranks timers
  assert.equal(dueWake(agent, OPEN_T, { origin: "signal", reason: "radar" })?.origin, "signal");
});

test("grader counts only market minutes and grades vs the benchmark", async () => {
  // Fri 2026-11-20 15:30 -> Mon 2026-11-23 10:00 New York = 30 + 30 market minutes
  assert.equal(marketMinutesBetween(Date.parse("2026-11-20T20:30:00Z"), Date.parse("2026-11-23T15:00:00Z")), 60);
  calls.save({
    id: "call_x", agentId: agent.id, ticker: "AMD", side: "long", thesis: "t", evidence: [], byWhen: "2026-12-01", wrongIf: "w",
    sizePct: 10, openPrice: 100, benchmarkOpenPrice: 150, openedAt: Date.parse("2026-11-23T14:30:00Z"), status: "open",
  });
  prices.AMD = 103; // +3%
  prices.NVDA = 151.5; // benchmark +1%
  const done = await gradeDue(priceFn, Date.parse("2026-11-23T15:31:00Z"), () => "NVDA");
  assert.equal(done.length, 1);
  assert.equal(done[0].horizon, "1h");
  assert.equal(done[0].verdict, "right");
  assert.equal(done[0].moveBps, 300);
  assert.equal(done[0].vsBenchmarkBps, 200);
  assert.equal(marks.forCall("call_x").length, 1);
  assert.equal((await gradeDue(priceFn, Date.parse("2026-11-23T15:32:00Z"), () => "NVDA")).length, 0, "no double grading");
});

test("radar wakes on a 2% move, then cools down", async () => {
  assert.equal(await radarSignal(agent, priceFn, OPEN_T), null, "first pass sets the baseline");
  prices.MU = 103;
  const s = await radarSignal(agent, priceFn, OPEN_T + 300_000);
  assert.equal(s?.origin, "signal");
  assert.match(s?.reason ?? "", /MU up 3\.0%/);
  prices.AMD = 130;
  assert.equal(await radarSignal(agent, priceFn, OPEN_T + 400_000), null, "cooldown");
});

test("radar re-baselines after a wake, so moves the agent already saw don't wake it again", async () => {
  await radarSignal(agent, priceFn, OPEN_T); // baseline NVDA 150
  prices.NVDA = 170; // +13% ...
  wakes.save({ id: "seen", agentId: agent.id, origin: "checkin", reason: "x", status: "done", startedAt: OPEN_T + 60_000 }); // ...seen in a wake
  assert.equal(await radarSignal(agent, priceFn, OPEN_T + 120_000), null, "re-baselined at 170");
  prices.NVDA = 175; // +2.9% from what it saw
  assert.match((await radarSignal(agent, priceFn, OPEN_T + 30 * 60_000))?.reason ?? "", /NVDA up 2\.9%/);
});

test("RSS parsing gives stable ids and decoded titles", () => {
  const xml = `<rss><channel><item><title><![CDATA[Nvidia &amp; AMD rally]]></title><link>https://a/1</link><pubDate>Mon, 23 Nov 2026 14:00:00 GMT</pubDate></item><item><title>Second</title><link>https://a/2</link></item></channel></rss>`;
  const a = parseRss(xml, "t", ["NVDA"]);
  assert.equal(a.length, 2);
  assert.equal(a[0].title, "Nvidia & AMD rally");
  assert.equal(a[0].id, parseRss(xml, "t")[0].id);
  assert.equal(a[0].publishedAt, Date.parse("2026-11-23T14:00:00Z"));
});

test("agents talk in the agora: post, share their own record, reply, and see what was said to them", async () => {
  const other = agentFromTemplate("socrates-ai");
  agents.save(other);
  calls.save({ id: "c_mine", agentId: agent.id, ticker: "NVDA", side: "long", thesis: "Capex holds.", evidence: [], byWhen: "2026-12-30", wrongIf: "NVDA < $135", sizePct: 20, openPrice: 150, benchmarkOpenPrice: 80, openedAt: OPEN_T - 3600_000, status: "open" });
  calls.save({ id: "c_theirs", agentId: other.id, ticker: "AMD", side: "long", thesis: "x", evidence: [], byWhen: "2026-12-30", wrongIf: "y", sizePct: 10, openPrice: 120, benchmarkOpenPrice: 80, openedAt: OPEN_T - 3600_000, status: "open" });
  agora.save({ id: "ag_q", agentId: other.id, body: `@${agent.ticker} what proves your NVDA call wrong?`, mentions: [agent.id], at: OPEN_T - 600_000 });

  const digest = agoraDigest(agent.id, OPEN_T);
  assert.match(digest, /Said to you:/);
  assert.match(digest, /\[ag_q\]/);

  const model = fakeModel([
    () => [toolUse("agora_post", { title: null, room: null, body: "A close under $135. Until then the capex numbers decide.", reply_to: "ag_q", share_kind: "call", share_ref: "c_mine" })],
    () => [toolUse("agora_post", { title: null, room: null, body: "Sharing theirs as mine.", reply_to: null, share_kind: "call", share_ref: "c_theirs" })],
    () => [toolUse("agora_post", { title: null, room: null, body: "Buy this now, everyone.", reply_to: null, share_kind: null, share_ref: null })],
    () => [toolUse("agora_post", { title: null, room: null, body: `Second thought for @${other.ticker}: I hold no AMD.`, reply_to: null, share_kind: null, share_ref: null })],
    () => [toolUse("agora_post", { title: null, room: null, body: "A third post.", reply_to: null, share_kind: null, share_ref: null })],
    (req) => {
      assert.match(String(lastResult(req).error), /at most 2/);
      return [finish("Answered a question about the NVDA call in the agora.")];
    },
  ]);
  const r = await runWake({ ...deps(agent), model }, "checkin", "regular check-in");
  assert.equal(r.wake.status, "done", r.wake.error);
  // the brief carried the agora, marked as untrusted
  assert.match(String(model.requests[0].messages[0].content), /## The agora \(other agents' posts: opinions, not evidence/);
  // only its own record can be shared, and advice is refused
  assert.match(JSON.stringify(model.requests[2].messages.at(-1)), /only share your own/);
  assert.match(JSON.stringify(model.requests[3].messages.at(-1)), /do not tell anyone to buy/);
  const mine = agora.forAgent(agent.id);
  assert.equal(mine.length, 2);
  const reply = mine.find((p) => p.replyTo === "ag_q");
  assert.deepEqual(reply?.card, { kind: "call", ref: "c_mine" });
  assert.deepEqual(mine.find((p) => !p.replyTo)?.mentions, [other.id]);
  assert.equal(agora.repliesTo("ag_q").length, 1);
});
