import assert from "node:assert/strict";
import { test } from "node:test";

import { checkTrade, requiredReserveUsd, type GuardInput } from "../src/guard/guard.js";

const NVDA = "0xb20000000000000000000078ee7ce2fE4908108C";
const TSLA = "0xb200000000000000000000000000000000007e5a";
const NOW = 1_800_000_000_000;

function base(over: Partial<GuardInput> = {}): GuardInput {
  return {
    side: "buy",
    stock: NVDA,
    amountUsd: 20,
    callId: "c1",
    calls: [{ id: "c1", stock: NVDA, side: "long", status: "open" }],
    scope: [NVDA, TSLA],
    tradable: [NVDA, TSLA],
    treasury: { usdc: 100, reserveUsd: 20, positionsUsd: {} },
    boughtTodayUsd: 0,
    market: { open: true, priceFresh: true, priceFrozen: false },
    quote: { lossBps: 30, quotedAt: NOW - 1_000 },
    now: NOW,
    killSwitch: false,
    ...over,
  };
}

const code = (r: ReturnType<typeof checkTrade>) => (r.ok ? "ok" : r.code);

test("a normal buy inside every limit passes", () => {
  assert.equal(code(checkTrade(base())), "ok");
});

test("buy needs an open call on the same stock", () => {
  assert.equal(code(checkTrade(base({ callId: undefined }))), "no_open_call");
  assert.equal(code(checkTrade(base({ calls: [{ id: "c1", stock: TSLA, side: "long", status: "open" }] }))), "no_open_call");
  assert.equal(code(checkTrade(base({ calls: [{ id: "c1", stock: NVDA, side: "long", status: "closed" }] }))), "no_open_call");
});

test("operating reserve is never spent", () => {
  // 100 USDC, 20 reserve -> 80 investable
  assert.equal(code(checkTrade(base({ amountUsd: 80, limits: { maxTradeUsd: 1000, maxDailyBuyUsd: 1000, maxPositionPct: 50 } , treasury: { usdc: 100, reserveUsd: 20, positionsUsd: { [TSLA.toLowerCase()]: 100 } } }))), "ok");
  assert.equal(code(checkTrade(base({ amountUsd: 81, limits: { maxTradeUsd: 1000, maxDailyBuyUsd: 1000 } }))), "reserve");
});

test("position cap at 50% of treasury (and lower creator caps)", () => {
  const t = { usdc: 100, reserveUsd: 0, positionsUsd: { [NVDA.toLowerCase()]: 40 } }; // total 140
  assert.equal(code(checkTrade(base({ amountUsd: 30, treasury: t }))), "ok"); // 70/140 = 50%
  assert.equal(code(checkTrade(base({ amountUsd: 31, treasury: t }))), "position_cap");
  assert.equal(code(checkTrade(base({ amountUsd: 10, treasury: t, limits: { maxPositionPct: 20 } }))), "position_cap");
  // a creator can't raise the cap above 50%
  assert.equal(code(checkTrade(base({ amountUsd: 31, treasury: t, limits: { maxPositionPct: 90 } }))), "position_cap");
});

test("tiny trades up to $2 pass the share cap so small treasuries can start", () => {
  const t = { usdc: 3, reserveUsd: 0, positionsUsd: {} };
  assert.equal(code(checkTrade(base({ amountUsd: 2, treasury: t }))), "ok");
});

test("market, price and route checks", () => {
  assert.equal(code(checkTrade(base({ market: { open: false, priceFresh: true, priceFrozen: false } }))), "market_closed");
  assert.equal(code(checkTrade(base({ market: { open: true, priceFresh: false, priceFrozen: false } }))), "stale_price");
  assert.equal(code(checkTrade(base({ market: { open: true, priceFresh: true, priceFrozen: true } }))), "price_frozen");
  assert.equal(code(checkTrade(base({ tradable: [TSLA] }))), "not_tradable");
  assert.equal(code(checkTrade(base({ scope: [TSLA] }))), "out_of_scope");
  assert.equal(code(checkTrade(base({ quote: { lossBps: 150, quotedAt: NOW } }))), "price_impact");
  assert.equal(code(checkTrade(base({ quote: { lossBps: 10, quotedAt: NOW - 60_000 } }))), "stale_quote");
});

test("size, daily and position-count limits", () => {
  assert.equal(code(checkTrade(base({ amountUsd: 0.5 }))), "too_small");
  assert.equal(code(checkTrade(base({ amountUsd: 30, limits: { maxTradeUsd: 25 } }))), "too_large");
  assert.equal(code(checkTrade(base({ boughtTodayUsd: 490 }))), "daily_cap");
  const t = { usdc: 1000, reserveUsd: 0, positionsUsd: { [TSLA.toLowerCase()]: 100 } };
  assert.equal(code(checkTrade(base({ treasury: t, limits: { maxOpenPositions: 1 } }))), "max_positions");
});

test("sales are never blocked by caps or market hours, only by route/impact/oversell", () => {
  const t = { usdc: 0, reserveUsd: 50, positionsUsd: { [NVDA.toLowerCase()]: 100 } };
  const sell = base({ side: "sell", amountUsd: 100, callId: undefined, calls: [], scope: [], treasury: t, market: { open: false, priceFresh: false, priceFrozen: false } });
  assert.equal(code(checkTrade(sell)), "ok");
  assert.equal(code(checkTrade({ ...sell, amountUsd: 150 })), "oversell");
  assert.equal(code(checkTrade({ ...sell, quote: { lossBps: 500, quotedAt: NOW } })), "price_impact");
});

test("kill switch stops everything", () => {
  assert.equal(code(checkTrade(base({ killSwitch: true }))), "kill_switch");
  assert.equal(code(checkTrade(base({ side: "sell", killSwitch: true }))), "kill_switch");
});

test("reserve is a share of lifetime income", () => {
  assert.equal(requiredReserveUsd(250), 50);
  assert.equal(requiredReserveUsd(250, 10), 25);
});
