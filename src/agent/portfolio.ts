import type { Agent, Trade } from "./types.js";
import { expenses as expenseStore, trades as tradeStore } from "../store/db.js";
import type { PriceFn } from "../data/prices.js";

/**
 * Paper portfolio, derived from the agent's filled trades. In paper mode the agent starts with
 * a notional USDC balance (its "income" so far); live mode will read the wallet instead.
 */

export type Position = { ticker: string; qty: number; costUsd: number; valueUsd: number | null; price: number | null };
export type Portfolio = {
  usdc: number;
  reserveUsd: number;
  investableUsd: number;
  positions: Position[];
  totalUsd: number;
  incomeUsd: number;
};

export const PAPER_START_USD = 1000;

export function paperIncome(agent: Agent): number {
  // Paper mode: one notional deposit. Live mode will sum fees collected from the coin.
  return agent.mode === "paper" ? PAPER_START_USD : 0;
}

export function holdings(fills: Trade[]): { usdcDelta: number; byTicker: Record<string, { qty: number; costUsd: number }> } {
  let usdcDelta = 0;
  const byTicker: Record<string, { qty: number; costUsd: number }> = {};
  for (const t of [...fills].sort((a, b) => a.at - b.at)) {
    if (t.status !== "filled") continue;
    const h = (byTicker[t.ticker] ??= { qty: 0, costUsd: 0 });
    if (t.side === "buy") {
      usdcDelta -= t.usd;
      h.qty += t.qty;
      h.costUsd += t.usd;
    } else {
      usdcDelta += t.usd;
      const frac = h.qty > 0 ? Math.min(1, t.qty / h.qty) : 1;
      h.costUsd -= h.costUsd * frac;
      h.qty = Math.max(0, h.qty - t.qty);
    }
  }
  return { usdcDelta, byTicker };
}

export async function portfolioOf(agent: Agent, price: PriceFn): Promise<Portfolio> {
  const income = paperIncome(agent);
  const { usdcDelta, byTicker } = holdings(tradeStore.forAgent(agent.id, 5000));
  // Inference bought via x402 is an operating cost: it comes out of the treasury, and out of the reserve first.
  const spent = expenseStore.forAgent(agent.id, 5000).reduce((s, e) => s + e.usd, 0);
  const usdc = income + usdcDelta - spent;
  const positions: Position[] = [];
  for (const [ticker, h] of Object.entries(byTicker)) {
    if (h.qty <= 1e-12) continue;
    const p = await price(ticker);
    positions.push({ ticker, qty: h.qty, costUsd: h.costUsd, price: p?.usd ?? null, valueUsd: p ? p.usd * h.qty : null });
  }
  const reserveUsd = Math.max(0, (income * agent.rules.reservePct) / 100 - spent);
  const totalUsd = usdc + positions.reduce((a, p) => a + (p.valueUsd ?? p.costUsd), 0);
  return { usdc, reserveUsd, investableUsd: Math.max(0, usdc - reserveUsd), positions, totalUsd, incomeUsd: income };
}
