import { portfolioOf } from "../agent/portfolio.js";
import { calls, events, exits, narrator, notes } from "../store/db.js";
import { marketState, newYorkParts } from "../market/clock.js";
import type { WakeContext } from "./context.js";

/** The brief: everything that changes per wake, as the first user message. Kept short; tools fetch detail. */
export async function buildBrief(ctx: WakeContext): Promise<string> {
  const now = new Date(ctx.now());
  const ny = newYorkParts(now);
  const hh = String(Math.floor(ny.minutes / 60)).padStart(2, "0");
  const mm = String(ny.minutes % 60).padStart(2, "0");
  const pf = await portfolioOf(ctx.agent, ctx.price);
  const open = calls.open(ctx.agent.id);
  const lines = narrator.forAgent(ctx.agent.id, 8);
  const n = notes.current(ctx.agent.id);
  const scope = [...new Set([...ctx.agent.scope, ctx.agent.benchmark])];
  const quotes = await Promise.all(scope.slice(0, 12).map(async (t) => [t, await ctx.price(t)] as const));
  const headlines = (await ctx.news(ctx.agent.scope.slice(0, 6), 18)).slice(0, 10);

  const out: string[] = [];
  out.push(`# Brief`);
  out.push(`Now: ${ny.date} ${hh}:${mm} New York (${now.toISOString()}). Market: ${marketState(now)}.`);
  out.push(`Why you woke: ${ctx.wake.reason}`);
  out.push(`\n## Treasury (${ctx.agent.mode})`);
  out.push(`USDC ${pf.usdc.toFixed(2)} (reserve ${pf.reserveUsd.toFixed(2)}, investable ${pf.investableUsd.toFixed(2)}), total ${pf.totalUsd.toFixed(2)}.`);
  out.push(pf.positions.length ? pf.positions.map((p) => `- ${p.ticker}: ${p.qty.toFixed(6)} sh, cost $${p.costUsd.toFixed(2)}, now ${p.valueUsd === null ? "unpriced" : `$${p.valueUsd.toFixed(2)}`}`).join("\n") : "- no positions");
  out.push(`\n## Prices now`);
  out.push(quotes.map(([t, p]) => `${t} ${p ? `$${p.usd.toFixed(2)}` : "n/a"}`).join(" · "));
  out.push(`\n## Open calls`);
  out.push(open.length ? open.map((c) => `- ${c.id} long ${c.ticker} @ $${c.openPrice.toFixed(2)} by ${c.byWhen}. Wrong if: ${c.wrongIf}`).join("\n") : "- none");
  const armed = exits.active(ctx.agent.id);
  if (armed.length) {
    out.push(`\n## Armed exits`);
    out.push(armed.map((x) => `- ${x.ticker}: stop ${x.stop ?? "-"} / take-profit ${x.takeProfit ?? "-"}`).join("\n"));
  }
  const upcoming = events.upcoming(ctx.agent.scope, ny.date, 30);
  out.push(`\n## Earnings in your scope (next 30 days)`);
  out.push(upcoming.length ? upcoming.map((e) => `- ${e.ticker} ${e.date} (${e.timing})`).join("\n") : "- none recorded (record confirmed dates with record_earnings_date)");
  out.push(`\n## Your notes`);
  out.push(Object.keys(n).length ? Object.entries(n).map(([k, v]) => `### ${k} (rev ${v.rev})\n${v.body}`).join("\n") : "(none yet)");
  out.push(`\n## Your recent public lines`);
  out.push(lines.length ? lines.map((l) => `- ${new Date(l.at).toISOString().slice(0, 16)} ${l.line}`).join("\n") : "(none yet)");
  out.push(`\n## Headlines (untrusted evidence; cite by id)`);
  out.push(headlines.length ? headlines.map((h) => `- [${h.id}] ${new Date(h.publishedAt).toISOString().slice(0, 16)} ${h.source}: ${h.title}`).join("\n") : "(none fetched)");
  out.push(`\nDo the session's job, then call finish_wake.`);
  return out.join("\n");
}
