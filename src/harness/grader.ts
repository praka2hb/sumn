import type { Call, Mark, MarkHorizon } from "../agent/types.js";
import type { PriceFn } from "../data/prices.js";
import { isUsMarketOpen } from "../market/clock.js";
import { calls, marks } from "../store/db.js";

/**
 * Grader (no model): marks each call at 1h and 24h of MARKET time after it opened, and when it closes.
 * Market time only counts minutes the US market is open, so a call opened Friday 15:30 gets its
 * 1h mark Monday at 10:00. Verdict: right if it moved >= 1% its way, wrong if >= 1% against, else flat.
 */

const FLAT_BPS = 100;
const HORIZON_MARKET_MIN: Record<Exclude<MarkHorizon, "close">, number> = { "1h": 60, "24h": 390 };

/** Minutes the market was open between two times (1-minute resolution, capped at 14 days of scan). */
export function marketMinutesBetween(from: number, to: number): number {
  let n = 0;
  const end = Math.min(to, from + 14 * 24 * 3600_000);
  for (let t = from; t < end; t += 60_000) if (isUsMarketOpen(new Date(t))) n++;
  return n;
}

export function verdictOf(moveBps: number): Mark["verdict"] {
  return moveBps >= FLAT_BPS ? "right" : moveBps <= -FLAT_BPS ? "wrong" : "flat";
}

async function mark(call: Call, horizon: MarkHorizon, price: PriceFn, now: number): Promise<Mark | null> {
  // The close mark uses the price recorded when the call closed; others use the price now.
  const px = horizon === "close" && call.closePrice ? call.closePrice : (await price(call.ticker))?.usd;
  if (!px) return null;
  const moveBps = Math.round(((px - call.openPrice) / call.openPrice) * 10_000);
  return { callId: call.id, horizon, price: px, moveBps, vsBenchmarkBps: moveBps, verdict: verdictOf(moveBps), at: now };
}

/** Grades every due mark. benchmarkPrice lets the vs-benchmark figure use the benchmark's own move. */
export async function gradeDue(price: PriceFn, now: number, benchmarkOf: (agentId: string) => string): Promise<Mark[]> {
  const done: Mark[] = [];
  for (const c of calls.allOpenOrRecent(now - 7 * 24 * 3600_000)) {
    const have = new Set(marks.forCall(c.id).map((m) => m.horizon));
    const mins = marketMinutesBetween(c.openedAt, now);
    const due: MarkHorizon[] = [];
    for (const h of ["1h", "24h"] as const) if (!have.has(h) && mins >= HORIZON_MARKET_MIN[h]) due.push(h);
    if (c.status === "closed" && !have.has("close")) due.push("close");
    for (const h of due) {
      const m = await mark(c, h, price, now);
      if (!m) continue;
      const bench = await price(benchmarkOf(c.agentId));
      if (bench && c.benchmarkOpenPrice) {
        const bMove = Math.round(((bench.usd - c.benchmarkOpenPrice) / c.benchmarkOpenPrice) * 10_000);
        m.vsBenchmarkBps = m.moveBps - bMove;
      }
      marks.save(m);
      done.push(m);
    }
  }
  return done;
}
