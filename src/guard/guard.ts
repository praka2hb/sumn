/**
 * The guard: pure checks that run in code before every agent swap. The model's output never bypasses it.
 * Every refusal has a machine code and a plain reason so it can be recorded and shown on the agent page.
 */

export type GuardLimits = {
  maxPositionPct: number; // creator rule, <= 50
  maxOpenPositions: number | null; // null = no limit
  reservePct: number; // share of lifetime income kept as an operating reserve
  minTradeUsd: number;
  maxTradeUsd: number;
  maxDailyBuyUsd: number;
  maxLossBps: number; // max (fees + price impact) per swap
  maxQuoteAgeMs: number;
};

export const DEFAULT_LIMITS: GuardLimits = {
  maxPositionPct: 50,
  maxOpenPositions: null,
  reservePct: 20,
  minTradeUsd: 1,
  maxTradeUsd: 250,
  maxDailyBuyUsd: 500,
  maxLossBps: 100,
  maxQuoteAgeMs: 30_000,
};

export type OpenCall = { id: string; stock: string; side: "long"; status: "open" | "closed" };

export type GuardInput = {
  side: "buy" | "sell";
  stock: string; // stock token address
  amountUsd: number; // USDC spent (buy) or value sold (sell)
  callId?: string;
  calls: OpenCall[];
  scope: string[]; // stock addresses the agent may hold
  tradable: string[]; // stock addresses with a usable USDC route
  treasury: {
    usdc: number; // USDC in the wallet
    reserveUsd: number; // reserve the agent must keep (computed from income)
    positionsUsd: Record<string, number>; // by stock address, marked now
  };
  boughtTodayUsd: number;
  market: { open: boolean; priceFresh: boolean; priceFrozen: boolean };
  quote: { lossBps: number; quotedAt: number };
  now: number;
  killSwitch: boolean;
  limits?: Partial<GuardLimits>;
};

export type GuardResult = { ok: true } | { ok: false; code: string; reason: string };

const lc = (s: string) => s.toLowerCase();
const refuse = (code: string, reason: string): GuardResult => ({ ok: false, code, reason });

export function totalTreasuryUsd(t: GuardInput["treasury"]): number {
  return t.usdc + Object.values(t.positionsUsd).reduce((a, b) => a + b, 0);
}

export function checkTrade(input: GuardInput): GuardResult {
  const L = { ...DEFAULT_LIMITS, ...input.limits };
  const stock = lc(input.stock);

  if (input.killSwitch) return refuse("kill_switch", "Trading is paused platform-wide.");
  if (!input.tradable.map(lc).includes(stock)) return refuse("not_tradable", "This stock has no usable USDC route.");
  if (!Number.isFinite(input.amountUsd) || input.amountUsd <= 0) return refuse("bad_amount", "Amount must be positive.");
  if (input.now - input.quote.quotedAt > L.maxQuoteAgeMs) return refuse("stale_quote", "The quote is too old; quote again.");
  if (input.quote.lossBps > L.maxLossBps) {
    return refuse("price_impact", `Fees and price impact are ${(input.quote.lossBps / 100).toFixed(2)}%, over the ${(L.maxLossBps / 100).toFixed(2)}% limit. Trade smaller.`);
  }

  // Sales: always allowed by caps (reducing risk), still subject to route, quote and impact checks above.
  if (input.side === "sell") {
    const held = input.treasury.positionsUsd[stock] ?? input.treasury.positionsUsd[input.stock] ?? 0;
    if (input.amountUsd > held * 1.02) return refuse("oversell", "Selling more than the position holds.");
    return { ok: true };
  }

  // Buys
  if (!input.scope.map(lc).includes(stock)) return refuse("out_of_scope", "This stock is outside the agent's scope.");
  const call = input.calls.find((c) => c.id === input.callId);
  if (!call || call.status !== "open" || lc(call.stock) !== stock) {
    return refuse("no_open_call", "Every buy needs an open call on this stock.");
  }
  if (!input.market.open) return refuse("market_closed", "New buys only while the US market is open.");
  if (!input.market.priceFresh) return refuse("stale_price", "The stock price is stale.");
  if (input.market.priceFrozen) return refuse("price_frozen", "The price feed is frozen (corporate action?).");
  if (input.amountUsd < L.minTradeUsd) return refuse("too_small", `Trades start at $${L.minTradeUsd}.`);
  if (input.amountUsd > L.maxTradeUsd) return refuse("too_large", `One trade is capped at $${L.maxTradeUsd}.`);
  if (input.boughtTodayUsd + input.amountUsd > L.maxDailyBuyUsd) return refuse("daily_cap", `Daily buys are capped at $${L.maxDailyBuyUsd}.`);

  const investable = input.treasury.usdc - input.treasury.reserveUsd;
  if (input.amountUsd > investable) {
    return refuse("reserve", `Only $${Math.max(0, investable).toFixed(2)} is investable; the operating reserve is never spent.`);
  }

  const total = totalTreasuryUsd(input.treasury);
  const after = (input.treasury.positionsUsd[stock] ?? input.treasury.positionsUsd[input.stock] ?? 0) + input.amountUsd;
  const capPct = Math.min(L.maxPositionPct, 50);
  // A trade up to $2 always passes the share cap (so tiny treasuries can start), as Spawn does.
  if (input.amountUsd > 2 && total > 0 && (after / total) * 100 > capPct) {
    return refuse("position_cap", `That would put ${((after / total) * 100).toFixed(1)}% of the treasury in one stock; the cap is ${capPct}%.`);
  }

  const held = Object.entries(input.treasury.positionsUsd).filter(([, v]) => v >= 1).map(([k]) => lc(k));
  if (L.maxOpenPositions !== null && !held.includes(stock) && held.length >= L.maxOpenPositions) {
    return refuse("max_positions", `The agent already holds ${held.length} positions; the limit is ${L.maxOpenPositions}.`);
  }
  return { ok: true };
}

/** Reserve the agent must keep: a share of everything it has earned, minus what operating costs already used. */
export function requiredReserveUsd(lifetimeIncomeUsd: number, reservePct = DEFAULT_LIMITS.reservePct): number {
  return Math.max(0, (lifetimeIncomeUsd * reservePct) / 100);
}
