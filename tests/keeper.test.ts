import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import type Anthropic from "@anthropic-ai/sdk";

import { validateDraft, draftAgent } from "../src/agent/drafter.js";
import { agentFromTemplate } from "../src/agent/templates.js";
import type { Agent, Trade } from "../src/agent/types.js";
import { comparePrices } from "../src/data/oracle.js";
import type { Price, PriceFn } from "../src/data/prices.js";
import { exitVerdict, runExits, runReviews, skipVerdict, updateArc } from "../src/harness/keeper.js";
import type { ModelCall } from "../src/harness/model.js";
import { earningsWake } from "../src/harness/scheduler.js";
import { nyToUtc, prevTradingDate } from "../src/market/clock.js";
import { agents, calls, events, exits, marks, narrator, posts, trades, useMemoryDb, wakes } from "../src/store/db.js";

const OPEN_T = Date.parse("2026-11-23T15:30:00Z"); // Mon 10:30 New York
let prices: Record<string, number>;
const priceFn: PriceFn = async (t) => (prices[t] ? ({ ticker: t, usd: prices[t], at: 0, source: "kyber" } as Price) : null);
const keeperDeps = (now = OPEN_T, open = true) => ({
  now: () => now,
  marketOpen: () => open,
  price: priceFn,
  killSwitch: () => false,
  quote: async (_side: "buy" | "sell", ticker: string, qty: number) => ({ lossBps: 20, quotedAt: now, usdIn: qty * prices[ticker], usdOut: qty * prices[ticker] * 0.998, qtyOut: qty * prices[ticker] * 0.998 }),
});

let agent: Agent;
beforeEach(() => {
  useMemoryDb();
  prices = { NVDA: 150, MU: 100 };
  agent = agentFromTemplate("socrates-ai");
  agents.save(agent);
});

const buy = (ticker: string, usd: number, price: number, at = OPEN_T - 3600_000): Trade => {
  const t: Trade = { id: `t_${ticker}_${at}`, agentId: agent.id, side: "buy", ticker, usd, qty: usd / price, price, mode: "paper", status: "filled", at };
  trades.save(t);
  return t;
};

test("market-time helpers handle DST and holidays", () => {
  assert.equal(new Date(nyToUtc("2026-11-23", 9 * 60 + 30)).toISOString(), "2026-11-23T14:30:00.000Z"); // EST
  assert.equal(new Date(nyToUtc("2026-07-01", 9 * 60 + 30)).toISOString(), "2026-07-01T13:30:00.000Z"); // EDT
  assert.equal(prevTradingDate("2026-11-30"), "2026-11-27"); // Monday -> Friday
  assert.equal(prevTradingDate("2026-11-27"), "2026-11-25"); // skips Thanksgiving
});

test("earnings: pre wake the afternoon before, post wake after the report, each once", () => {
  agent = { ...agent, scope: ["NVDA", "AVGO"] };
  agents.save(agent);
  wakes.save({ id: "w0", agentId: agent.id, origin: "first_research", reason: "x", status: "done", startedAt: 0 });
  events.save({ id: "AVGO:2026-12-09", ticker: "AVGO", date: "2026-12-09", timing: "amc", source: "test", recordedBy: agent.id });
  assert.equal(earningsWake(agent, Date.parse("2026-12-08T16:00:00Z")), null, "Dec 8 11:00 NY: too early");
  const pre = earningsWake(agent, Date.parse("2026-12-08T18:00:00Z")); // Dec 8 13:00 NY
  assert.equal(pre?.origin, "earnings_pre");
  wakes.save({ id: "w1", agentId: agent.id, origin: "earnings_pre", reason: pre!.reason, status: "done", startedAt: Date.parse("2026-12-08T18:00:00Z") });
  assert.equal(earningsWake(agent, Date.parse("2026-12-09T15:00:00Z")), null, "pre already ran; report not out yet");
  const post = earningsWake(agent, Date.parse("2026-12-09T21:45:00Z")); // 16:45 NY, after amc report
  assert.equal(post?.origin, "earnings_post");
  wakes.save({ id: "w2", agentId: agent.id, origin: "earnings_post", reason: post!.reason, status: "done", startedAt: Date.parse("2026-12-09T21:45:00Z") });
  assert.equal(earningsWake(agent, Date.parse("2026-12-10T15:00:00Z")), null);
});

test("exit engine sells the whole position on a stop, closes the call, and says so", async () => {
  buy("NVDA", 300, 150);
  calls.save({ id: "c1", agentId: agent.id, ticker: "NVDA", side: "long", thesis: "t", evidence: [], byWhen: "2026-12-30", wrongIf: "w", sizePct: 30, openPrice: 150, benchmarkOpenPrice: 50, openedAt: OPEN_T - 3600_000, status: "open" });
  exits.save({ id: "x1", agentId: agent.id, ticker: "NVDA", callId: "c1", stop: 140, takeProfit: 180, status: "armed", armedAt: OPEN_T - 3600_000 });
  assert.equal((await runExits(agent, keeperDeps())).length, 0, "price 150: nothing fires");
  prices.NVDA = 139;
  assert.equal((await runExits(agent, keeperDeps(OPEN_T, false))).length, 0, "market closed: exits wait");
  const fired = await runExits(agent, keeperDeps());
  assert.equal(fired.length, 1);
  assert.equal(fired[0].side, "sell");
  assert.ok(Math.abs(fired[0].qty - 2) < 1e-9, "sells all 2 shares");
  assert.equal(calls.get("c1")?.status, "closed");
  assert.match(calls.get("c1")?.closeReason ?? "", /stop hit/);
  assert.equal(exits.active(agent.id).length, 0);
  assert.match(narrator.forAgent(agent.id)[0].line, /Stop hit: sold all NVDA/);
});

test("reviews grade skips and exits at 24h", async () => {
  posts.save({ id: "skip1", agentId: agent.id, kind: "skip", body: "x", data: { ticker: "MU", priceAtSkip: 100 }, at: OPEN_T - 25 * 3600_000 });
  trades.save({ id: "sell1", agentId: agent.id, side: "sell", ticker: "NVDA", usd: 150, qty: 1, price: 150, mode: "paper", status: "filled", at: OPEN_T - 25 * 3600_000 });
  prices.MU = 106; // skipped and it ran +6%: missed
  prices.NVDA = 140; // sold and it fell 6.7%: saved
  const r = await runReviews(agent, priceFn, OPEN_T);
  const byId = Object.fromEntries(r.map((x) => [x.subjectId, x.verdict]));
  assert.deepEqual(byId, { skip1: "missed", sell1: "saved" });
  assert.equal((await runReviews(agent, priceFn, OPEN_T + 60_000)).length, 0, "once per horizon");
  assert.equal(skipVerdict(-400), "dodged");
  assert.equal(exitVerdict(500), "early");
  assert.equal(exitVerdict(50), "right");
});

test("persona arc moves after three wrong 24h grades in a row, then back after three right", () => {
  const mkCall = (id: string, at: number, verdict: "right" | "wrong") => {
    calls.save({ id, agentId: agent.id, ticker: "NVDA", side: "long", thesis: "t", evidence: [], byWhen: "x", wrongIf: "w", sizePct: 10, openPrice: 100, benchmarkOpenPrice: 100, openedAt: at, status: "closed" });
    marks.save({ callId: id, horizon: "24h", price: 100, moveBps: verdict === "right" ? 200 : -200, vsBenchmarkBps: 0, verdict, at });
  };
  mkCall("a", 1, "wrong");
  mkCall("b", 2, "wrong");
  assert.equal(updateArc(agent, 10), null, "two is not enough");
  mkCall("c", 3, "wrong");
  assert.equal(updateArc(agent, 10), "doubting");
  agent = agents.get(agent.id)!;
  assert.equal(agent.persona?.arc.state, "doubting");
  mkCall("d", 4, "right");
  mkCall("e", 5, "right");
  mkCall("f", 6, "right");
  assert.equal(updateArc(agent, 20), "devout");
  assert.match(narrator.forAgent(agent.id)[0].line, /Socrates's arc changed to "devout"/);
});

test("price check: stale oracle blocks, >3% gap freezes, no feed passes", () => {
  assert.deepEqual(
    { fresh: comparePrices(166, { usd: 164.66, ok: true }).fresh, frozen: comparePrices(166, { usd: 164.66, ok: true }).frozen },
    { fresh: true, frozen: false },
  );
  assert.equal(comparePrices(180, { usd: 164.66, ok: true }).frozen, true);
  assert.equal(comparePrices(166, { usd: 164.66, ok: false }).fresh, false);
  assert.equal(comparePrices(166, null).frozen, false);
});

test("drafter: code validation drops untradable tickers, fixes the benchmark, refuses living people", () => {
  const raw = {
    name: "Memory Monk",
    ticker: "mem-1",
    mission: "Trade the memory cycle.",
    scope: ["MU", "SKHYc", "SMCI", "SNDK"],
    benchmark: "SMCI",
    rules: { max_position_pct: 90, max_open_positions: 3, holding_style: "weeks" as const },
    persona: { curated_id: null, name: "Elon", kind: "original" as const, era: null, twist: "x", voice: [], catchphrases: [], signal_bias: [], ritual: "r", arc_good: "g", arc_bad: "b", avoid: [] },
    unavailable: [],
    activity_warning: null,
    first_questions: ["q1"],
  };
  const d = validateDraft("memory cycle", "Elon Musk", raw);
  assert.deepEqual(d.agent.scope, ["MU", "SKHY", "SNDK"]);
  assert.equal(d.agent.benchmark, "MU");
  assert.equal(d.agent.ticker, "MEM");
  assert.equal(d.agent.rules.maxPositionPct, 50, "capped at 50");
  assert.equal(d.agent.persona, null);
  assert.ok(d.personaRefused);
  assert.ok(d.warnings.some((w) => /SMCI/.test(w)));
});

test("drafter: calls the model once and builds an original persona with arc states", async () => {
  const model: ModelCall = async () =>
    ({
      id: "m",
      type: "message",
      role: "assistant",
      model: "fake",
      stop_reason: "tool_use",
      stop_details: null,
      usage: { input_tokens: 1, output_tokens: 1 },
      content: [
        {
          type: "tool_use",
          id: "t",
          name: "submit_plan",
          input: {
            name: "Captain Gap",
            ticker: "GAP",
            mission: "Raid big gaps.",
            scope: ["NVDA", "TSLA"],
            benchmark: "NVDA",
            rules: { max_position_pct: 25, max_open_positions: 4, holding_style: "days" },
            persona: { curated_id: null, name: "Old Salt", kind: "archetype", era: "age of sail", twist: "raids gaps", voice: ["logbook"], catchphrases: ["Onward."], signal_bias: ["gaps"], ritual: "log entries", arc_good: "sailing", arc_bad: "becalmed", avoid: [] },
            unavailable: [{ wanted: "shorting", reason: "long only", substitute: null }],
            activity_warning: null,
            first_questions: ["Which gaps fill?"],
          },
        },
      ],
    }) as unknown as Anthropic.Beta.BetaMessage;
  const d = await draftAgent("raid big gaps, short the losers", "a pirate", model);
  assert.equal(d.agent.persona?.name, "Old Salt");
  assert.equal(d.agent.persona?.arc.bad, "becalmed");
  assert.equal(d.unavailable[0].wanted, "shorting");
});

test("drafter keeps the curated philosopher selected by name", () => {
  const d = validateDraft("Compare each earnings forecast with reality", "Hypatia", {
    name: "Earnings Analyst",
    ticker: "HYP",
    mission: "Forecast earnings",
    scope: ["NVDA"],
    benchmark: "NVDA",
    rules: { max_position_pct: 25, max_open_positions: 4, holding_style: "days" },
    persona: null,
    unavailable: [],
    activity_warning: null,
    first_questions: [],
  });
  assert.equal(d.agent.persona?.id, "hypatia-evidence");
  assert.equal(d.agent.persona?.arc.state, "calibrated");
});
