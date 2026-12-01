/**
 * Run one wake for one agent right now (calls Claude; costs tokens).
 *   pnpm agent:wake <agentId|ticker> [origin] ["reason"]
 *   pnpm agent:wake SNIPE study
 *   pnpm agent:wake SOCR creator "CREATOR: what's your view on NVDA this week?"
 * Without an origin it runs whatever the scheduler says is due.
 */
import "dotenv/config";

import type { WakeOrigin } from "../../src/agent/types.js";
import { liveDeps } from "../../src/harness/deps.js";
import { canThink } from "../../src/venice/funding.js";
import { runWake } from "../../src/harness/runner.js";
import { dueWake } from "../../src/harness/scheduler.js";
import { SESSIONS } from "../../src/harness/sessions.js";
import { agents } from "../../src/store/db.js";

const [key, originArg, reasonArg] = process.argv.slice(2);
const agent = agents.all().find((a) => a.id === key || a.ticker === key?.toUpperCase());
if (!agent) {
  console.log("usage: pnpm agent:wake <agentId|ticker> [origin] [reason]");
  process.exit(1);
}
let origin = originArg as WakeOrigin | undefined;
let reason = reasonArg ?? "manual wake";
if (origin && !(origin in SESSIONS)) throw new Error(`unknown origin ${origin}; one of ${Object.keys(SESSIONS).join(", ")}`);
if (!origin) {
  const due = dueWake(agent, Date.now());
  if (!due) {
    console.log("nothing due");
    process.exit(0);
  }
  origin = due.origin;
  reason = due.reason;
}

const think = await canThink(agent);
if (think.funding) {
  const f = think.funding;
  console.log(`inference funding: ${f.status} (Venice balance $${f.balanceAfter.toFixed(2)}${f.paidUsd ? `, paid $${f.paidUsd.toFixed(2)} via x402` : ""})`);
}
if (!think.ok) {
  console.log(`not waking: ${think.funding?.detail ?? think.funding?.status}`);
  process.exit(0);
}
console.log(`waking ${agent.name} ($${agent.ticker}): ${origin} — ${reason}`);
const t0 = Date.now();
const r = await runWake(liveDeps(agent), origin, reason);
console.log(`\n${r.wake.status} in ${((Date.now() - t0) / 1000).toFixed(1)}s, ${r.turns} turns, tokens in ${r.wake.usage?.input} (cached ${r.wake.usage?.cacheRead}) out ${r.wake.usage?.output}, cost $${(r.wake.usage?.costUsd ?? 0).toFixed(4)}`);
for (const c of r.toolCalls) console.log(`  ${c.isError ? "✗" : "✓"} ${c.name} ${JSON.stringify(c.input).slice(0, 140)}`);
if (r.wake.error) console.log(`error: ${r.wake.error}`);
if (r.line) {
  console.log(`\npage: ${r.line.line}`);
  if (r.line.inCharacter) console.log(`${agent.persona?.name}: ${r.line.inCharacter}`);
}
if (r.wake.summary) console.log(`summary: ${r.wake.summary}`);
