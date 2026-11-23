import type { Agent } from "../agent/types.js";
import type { PriceFn } from "../data/prices.js";
import { calls, kv, wakes } from "../store/db.js";
import { holdings } from "../agent/portfolio.js";
import { trades } from "../store/db.js";
import type { DueWake } from "./scheduler.js";

/**
 * Radar (no model): every few minutes, compare prices of what an agent holds, has a call on, or scopes
 * against the last price it saw. A move of >= 2% wakes it, at most once per 15 minutes per agent.
 */

const MOVE_BPS = 200;
const COOLDOWN_MS = 15 * 60_000;

export async function radarSignal(agent: Agent, price: PriceFn, now: number): Promise<DueWake | null> {
  const held = Object.entries(holdings(trades.forAgent(agent.id, 5000)).byTicker).filter(([, h]) => h.qty > 0).map(([t]) => t);
  const watched = [...new Set([...held, ...calls.open(agent.id).map((c) => c.ticker), ...agent.scope])].slice(0, 12);
  const key = `radar:${agent.id}`;
  const state = kv.get<{ last: Record<string, number>; firedAt: number; setAt?: number }>(key) ?? { last: {}, firedAt: 0 };
  // The agent saw fresh prices in its last wake: moves before that are old news, so re-baseline.
  const lastWakeAt = wakes.recent(agent.id, 20).find((w) => w.status === "done")?.startedAt ?? 0;
  if (lastWakeAt > (state.setAt ?? 0)) {
    state.last = {};
    state.setAt = lastWakeAt;
  }
  let best: { ticker: string; bps: number; from: number; to: number } | null = null;
  for (const t of watched) {
    const p = await price(t);
    if (!p) continue;
    const prev = state.last[t];
    if (prev) {
      const bps = Math.round(((p.usd - prev) / prev) * 10_000);
      if (Math.abs(bps) >= MOVE_BPS && (!best || Math.abs(bps) > Math.abs(best.bps))) best = { ticker: t, bps, from: prev, to: p.usd };
    }
    if (!prev || best?.ticker === t) state.last[t] = p.usd; // baseline moves only when first seen or when it fires
  }
  if (best && now - state.firedAt >= COOLDOWN_MS) {
    state.firedAt = now;
    kv.set(key, state);
    const dir = best.bps > 0 ? "up" : "down";
    const held_ = held.includes(best.ticker) ? " (you hold it)" : "";
    return { origin: "signal", reason: `radar: ${best.ticker} ${dir} ${(Math.abs(best.bps) / 100).toFixed(1)}% ($${best.from.toFixed(2)} -> $${best.to.toFixed(2)})${held_}` };
  }
  kv.set(key, state);
  return null;
}
