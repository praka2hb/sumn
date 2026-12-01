import assert from "node:assert/strict";
import { test } from "node:test";

import { AGENT_COIN, KYBER_ROUTER, TRADABLE_STOCKS, USDC, stockBySymbol } from "../src/config/addresses.js";
import { buildAgentLaunchParams } from "../src/coin/launch.js";
import { buildAgentPolicyRules } from "../src/wallet/policy.js";
import { isUsMarketOpen, marketState } from "../src/market/clock.js";

const AGENT = "0x5fA59300b772D54451e6921c4a0db8FD3dDAD8cE" as const;

test("launch params: USDC pair, start price derived from FDV, agent split, rules off", () => {
  const p = buildAgentLaunchParams({ name: "Mars Desk", symbol: "MARS", metadataURI: "ipfs://x", agentWallet: AGENT });
  assert.equal(p.stock, USDC);
  assert.equal(p.startFdvUsd, 10_000n * 10n ** 18n);
  assert.equal(p.startFdvStock, 10_000n * 10n ** 6n);
  assert.equal(p.startFdvStock * 10n ** 12n, p.startFdvUsd, "start price matches the claimed FDV exactly");
  assert.equal(p.agent, AGENT);
  assert.equal(p.agentShareBps, AGENT_COIN.agentShareBps);
  assert.equal(p.noVaultShare, true);
  assert.equal(p.devBuyStock, 0n);
  assert.ok(!p.rules.shadowPeg && !p.rules.redDay && !p.rules.earnings, "price rules need a feed; USDC has none");
});

test("launch params: FDV bounds and input validation", () => {
  const ok = { name: "A", symbol: "AB", metadataURI: "", agentWallet: AGENT };
  assert.throws(() => buildAgentLaunchParams({ ...ok, startFdvUsd: 4_999 }));
  assert.throws(() => buildAgentLaunchParams({ ...ok, startFdvUsd: 50_001 }));
  assert.throws(() => buildAgentLaunchParams({ ...ok, startFdvUsd: 10_000.5 }));
  assert.throws(() => buildAgentLaunchParams({ ...ok, symbol: "bad-sym" }));
  assert.equal(buildAgentLaunchParams({ ...ok, startFdvUsd: 50_000 }).startFdvStock, 50_000n * 10n ** 6n);
});

test("policy: default deny, only approvals to Kyber and swaps through Kyber, no ETH, Base only", () => {
  const all = buildAgentPolicyRules();
  assert.equal(all.length, 5, "4 transaction rules + 1 x402 typed-data rule (tested in venice.test.ts)");
  assert.ok(all.every((r) => r.action === "ALLOW" && (r.method as string) !== "*"), "no catch-all rule");
  const rules = all.filter((r) => r.method !== "eth_signTypedData_v4");
  assert.equal(rules.length, 4);
  for (const r of rules) {
    const chain = r.conditions.find((c) => c.field === "chain_id");
    assert.equal(chain?.value, "8453");
    const value = r.conditions.find((c) => c.field === "value");
    assert.equal(value?.value, "0", "never sends ETH");
  }
  const approve = rules.find((r) => r.name.startsWith("Approve"))!;
  const tokens = approve.conditions.find((c) => c.field === "to")!.value as string[];
  assert.equal(tokens.length, 1 + TRADABLE_STOCKS.length);
  assert.ok(tokens.includes(USDC));
  assert.equal(approve.conditions.find((c) => c.field === "approve.spender")!.value, KYBER_ROUTER);
  const swap = rules.find((r) => r.name.startsWith("Swap"))!;
  assert.equal(swap.conditions.find((c) => c.field === "to")!.value, KYBER_ROUTER);
});

test("stock lookup: tickers ending in C (INTC) and token symbols (NVDAc) both resolve", () => {
  assert.equal(stockBySymbol("INTC").ticker, "INTC");
  assert.equal(stockBySymbol("intc").ticker, "INTC");
  assert.equal(stockBySymbol("NVDAc").ticker, "NVDA");
  assert.equal(stockBySymbol("NVDA").ticker, "NVDA");
  assert.throws(() => stockBySymbol("ZZZZ"));
});

test("tradable universe: 38 stocks, all with a USDC pool", () => {
  assert.equal(TRADABLE_STOCKS.length, 38);
  assert.ok(TRADABLE_STOCKS.every((s) => s.address.toLowerCase().startsWith("0xb2") && s.usdcPool));
  assert.equal(TRADABLE_STOCKS.filter((s) => s.chainlinkFeed).length, 13);
});

test("market clock: regular hours, weekends, holidays, early close", () => {
  // Mon 2026-11-23 10:00 New York = 15:00 UTC
  assert.equal(isUsMarketOpen(new Date("2026-11-23T15:00:00Z")), true);
  assert.equal(isUsMarketOpen(new Date("2026-11-23T14:29:00Z")), false); // 09:29
  assert.equal(isUsMarketOpen(new Date("2026-11-23T21:00:00Z")), false); // 16:00
  assert.equal(isUsMarketOpen(new Date("2026-11-22T15:00:00Z")), false); // Sunday
  assert.equal(isUsMarketOpen(new Date("2026-11-26T15:00:00Z")), false); // Thanksgiving
  assert.equal(isUsMarketOpen(new Date("2026-11-27T17:30:00Z")), true); // 12:30, early close day
  assert.equal(isUsMarketOpen(new Date("2026-11-27T18:30:00Z")), false); // 13:30
  assert.equal(marketState(new Date("2026-11-23T13:00:00Z")), "pre"); // 08:00
  assert.equal(marketState(new Date("2026-11-23T22:00:00Z")), "post"); // 17:00
});
