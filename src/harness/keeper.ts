import { holdings } from "../agent/portfolio.js";
import type { Agent, NarratorLine, Review, Trade } from "../agent/types.js";
import { stockBySymbol } from "../config/addresses.js";
import type { PriceFn } from "../data/prices.js";
import { checkTrade } from "../guard/guard.js";
import { agents, calls, exits, marks, narrator, newId, posts, reviews, trades } from "../store/db.js";
import type { WakeContext } from "./context.js";

/**
 * The keeper: jobs that run every tick with no model call.
 *  - exits:   armed stops / take-profits sell the whole position when hit (market hours)
 *  - reviews: skipped signals and exits are re-priced at 24h / 7d / 30d
 *  - arcs:    persona story arcs move with the agent's last three 24h grades
 * Every effect is recorded and gets a plain narrator line.
 */

type KeeperDeps = Pick<WakeContext, "now" | "marketOpen" | "price" | "quote" | "killSwitch">;

const say = (agentId: string, line: string, at: number, evidence: NarratorLine["evidence"] = "observed") =>
  narrator.save({ id: newId("line"), agentId, line, inCharacter: null, evidence, at });

export async function runExits(agent: Agent, d: KeeperDeps): Promise<Trade[]> {
  if (!d.marketOpen()) return [];
  const fired: Trade[] = [];
  const held = holdings(trades.forAgent(agent.id, 5000)).byTicker;
  for (const x of exits.active(agent.id)) {
    const qty = held[x.ticker]?.qty ?? 0;
    if (qty <= 1e-12) {
      exits.save({ ...x, status: "cancelled" }); // position already gone
      continue;
    }
    const p = await d.price(x.ticker);
    if (!p) continue;
    const hitStop = x.stop !== null && p.usd <= x.stop;
    const hitTp = x.takeProfit !== null && p.usd >= x.takeProfit;
    if (!hitStop && !hitTp) continue;

    const q = await d.quote("sell", x.ticker, qty);
    const verdict = checkTrade({
      side: "sell",
      stock: stockBySymbol(x.ticker).address,
      amountUsd: q.usdOut,
      calls: [],
      scope: [],
      tradable: [stockBySymbol(x.ticker).address],
      treasury: { usdc: 0, reserveUsd: 0, positionsUsd: { [stockBySymbol(x.ticker).address.toLowerCase()]: q.usdOut } },
      boughtTodayUsd: 0,
      market: { open: true, priceFresh: true, priceFrozen: false },
      quote: { lossBps: q.lossBps, quotedAt: q.quotedAt },
      now: d.now(),
      killSwitch: d.killSwitch(),
      limits: { maxLossBps: 300 }, // exits accept more slippage than entries
    });
    if (!verdict.ok) {
      say(agent.id, `Exit on ${x.ticker} triggered at $${p.usd.toFixed(2)} but the sale was refused (${verdict.code}); will retry.`, d.now());
      continue;
    }
    const kind = hitStop ? "stop" : "take-profit";
    const t: Trade = {
      id: newId("trade"),
      agentId: agent.id,
      callId: x.callId,
      side: "sell",
      ticker: x.ticker,
      usd: q.usdOut,
      qty,
      price: q.usdOut / qty,
      mode: agent.mode,
      status: "filled",
      reason: `${kind} hit at $${p.usd.toFixed(2)}`,
      at: d.now(),
    };
    trades.save(t);
    exits.save({ ...x, status: "fired", firedAt: d.now(), firedAtPrice: p.usd });
    const call = x.callId ? calls.get(x.callId) : calls.open(agent.id).find((c) => c.ticker === x.ticker);
    if (call && call.status === "open") calls.save({ ...call, status: "closed", closedAt: d.now(), closeReason: t.reason, closePrice: p.usd });
    say(agent.id, `${kind === "stop" ? "Stop" : "Take-profit"} hit: sold all ${x.ticker} at $${t.price.toFixed(2)} for $${t.usd.toFixed(2)}.`, d.now());
    fired.push(t);
  }
  return fired;
}

const HORIZONS: [Review["horizon"], number][] = [
  ["24h", 24 * 3600_000],
  ["7d", 7 * 24 * 3600_000],
  ["30d", 30 * 24 * 3600_000],
];
const FLAT_BPS = 300;

export function skipVerdict(moveBps: number): Review["verdict"] {
  return moveBps >= FLAT_BPS ? "missed" : moveBps <= -FLAT_BPS ? "dodged" : "flat";
}
export function exitVerdict(moveBps: number): Review["verdict"] {
  return moveBps >= FLAT_BPS ? "early" : moveBps <= -FLAT_BPS ? "saved" : "right";
}

export async function runReviews(agent: Agent, price: PriceFn, now: number): Promise<Review[]> {
  const done: Review[] = [];
  const subjects: { subject: Review["subject"]; id: string; ticker: string; ref: number; at: number }[] = [];
  for (const p of posts.forAgent(agent.id, { kind: "skip", limit: 200 })) {
    const data = p.data as { ticker?: string | null; priceAtSkip?: number | null } | undefined;
    if (data?.ticker && data.priceAtSkip) subjects.push({ subject: "skip", id: p.id, ticker: String(data.ticker).toUpperCase(), ref: data.priceAtSkip, at: p.at });
  }
  for (const t of trades.forAgent(agent.id, 500)) {
    if (t.side === "sell" && t.status === "filled") subjects.push({ subject: "exit", id: t.id, ticker: t.ticker, ref: t.price, at: t.at });
  }
  for (const s of subjects) {
    for (const [h, ms] of HORIZONS) {
      const id = `${s.id}:${h}`;
      if (now - s.at < ms || now - s.at > ms + 3 * 24 * 3600_000 || reviews.has(id)) continue;
      const p = await price(s.ticker);
      if (!p) continue;
      const moveBps = Math.round(((p.usd - s.ref) / s.ref) * 10_000);
      const r: Review = { id, agentId: agent.id, subject: s.subject, subjectId: s.id, ticker: s.ticker, horizon: h, refPrice: s.ref, price: p.usd, moveBps, verdict: s.subject === "skip" ? skipVerdict(moveBps) : exitVerdict(moveBps), at: now };
      reviews.save(r);
      done.push(r);
      const what = s.subject === "skip" ? `Skipped ${s.ticker} ${h} ago` : `Sold ${s.ticker} ${h} ago`;
      say(agent.id, `${what}: ${moveBps >= 0 ? "+" : ""}${(moveBps / 100).toFixed(1)}% since, review: ${r.verdict}.`, now);
    }
  }
  return done;
}

/** Moves the persona arc after 3 right or 3 wrong 24h grades in a row. Returns the new state if it changed. */
export function updateArc(agent: Agent, now: number): string | null {
  const p = agent.persona;
  if (!p?.arc.good || !p.arc.bad) return null;
  const last = calls
    .forAgent(agent.id, 50)
    .map((c) => marks.forCall(c.id).find((m) => m.horizon === "24h"))
    .filter((m): m is NonNullable<typeof m> => !!m && m.verdict !== "flat")
    .sort((a, b) => b.at - a.at)
    .slice(0, 3);
  if (last.length < 3) return null;
  const next = last.every((m) => m.verdict === "right") ? p.arc.good : last.every((m) => m.verdict === "wrong") ? p.arc.bad : null;
  if (!next || next === p.arc.state) return null;
  const updated = { ...agent, persona: { ...p, arc: { ...p.arc, state: next } } };
  agents.save(updated);
  say(agent.id, `${p.name}'s arc changed to "${next}" after three ${next === p.arc.good ? "right" : "wrong"} calls in a row.`, now, "observed");
  return next;
}
