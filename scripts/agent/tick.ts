/**
 * The agents' clock. Each tick: grade due calls, run the radar, then run at most one due wake per agent.
 *   pnpm agent:tick            # one tick
 *   pnpm agent:tick --loop     # tick every 2 minutes
 *   pnpm agent:tick --dry      # print what would wake, call no model
 */
import "dotenv/config";

import { livePrice } from "../../src/data/prices.js";
import { liveDeps } from "../../src/harness/deps.js";
import { gradeDue } from "../../src/harness/grader.js";
import { runExits, runReviews, updateArc } from "../../src/harness/keeper.js";
import { canThink } from "../../src/venice/funding.js";
import { radarSignal } from "../../src/harness/radar.js";
import { runWake } from "../../src/harness/runner.js";
import { dueWake, idleLine } from "../../src/harness/scheduler.js";
import { agents } from "../../src/store/db.js";

const LOOP = process.argv.includes("--loop");
const DRY = process.argv.includes("--dry");
const EVERY_MS = 2 * 60_000;

async function tick() {
  const now = Date.now();
  const list = agents.all().filter((a) => a.status === "active");
  const graded = await gradeDue(livePrice, now, (id) => agents.get(id)?.benchmark ?? "NVDA");
  for (const m of graded) console.log(`graded ${m.callId} ${m.horizon}: ${m.verdict} (${(m.moveBps / 100).toFixed(2)}%, vs bench ${(m.vsBenchmarkBps / 100).toFixed(2)}%)`);

  // Keeper jobs (no model): exits, reviews, persona arcs.
  for (const a of list) {
    const d = liveDeps(a);
    for (const t of await runExits(a, d)) console.log(`${a.ticker}: exit fired, sold ${t.ticker} at $${t.price.toFixed(2)} (${t.reason})`);
    for (const r of await runReviews(a, livePrice, now)) console.log(`${a.ticker}: review ${r.subject} ${r.ticker} ${r.horizon}: ${r.verdict}`);
    const arc = updateArc(a, now);
    if (arc) console.log(`${a.ticker}: persona arc -> ${arc}`);
  }

  // One agent at a time: keeps per-wake cost attribution exact and spend predictable.
  for (const a of agents.all().filter((x) => x.status === "active")) {
    const signal = (await radarSignal(a, livePrice, now)) ?? undefined;
    const due = dueWake(a, now, signal);
    if (!due) {
      console.log(`${a.ticker}: ${idleLine(a)}`);
      continue;
    }
    console.log(`${a.ticker}: ${due.origin} — ${due.reason}`);
    if (DRY) continue;
    const think = await canThink(a); // on Venice the agent must be able to pay for its own inference
    if (!think.ok) {
      console.log(`${a.ticker}: can't pay for inference (${think.funding?.status}); skipping`);
      continue;
    }
    const r = await runWake(liveDeps(a), due.origin, due.reason);
    console.log(`${a.ticker}: ${r.wake.status} ($${(r.wake.usage?.costUsd ?? 0).toFixed(4)})${r.line ? ` · ${r.line.line}` : ""}${r.wake.error ? ` · ${r.wake.error}` : ""}`);
  }
}

await tick();
if (LOOP) {
  setInterval(() => void tick().catch((e) => console.error("tick failed:", e)), EVERY_MS);
}
