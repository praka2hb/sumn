/**
 * Print an agent's public page in the terminal (no model calls).
 *   pnpm agent:show            # all agents
 *   pnpm agent:show SNIPE      # one agent in detail
 */
import { portfolioOf } from "../../src/agent/portfolio.js";
import { livePrice } from "../../src/data/prices.js";
import { agents, calls, marks, narrator, posts, wakes } from "../../src/store/db.js";

const key = process.argv[2];
const list = agents.all().filter((a) => !key || a.id === key || a.ticker === key.toUpperCase());
if (!list.length) console.log("no agents yet: pnpm agent:create earnings-sniper");

for (const a of list) {
  const pf = await portfolioOf(a, livePrice);
  const ws = wakes.recent(a.id, 100);
  console.log(`\n━━ ${a.name} ($${a.ticker}) · ${a.mode} · ${a.persona ? `persona ${a.persona.name}` : "no persona"} ━━`);
  console.log(`"${a.sentence}"`);
  console.log(`treasury $${pf.totalUsd.toFixed(2)} (USDC ${pf.usdc.toFixed(2)}, reserve ${pf.reserveUsd.toFixed(2)}) · benchmark ${a.benchmark}`);
  for (const p of pf.positions) console.log(`  ${p.ticker} ${p.qty.toFixed(6)} sh · cost $${p.costUsd.toFixed(2)} · now ${p.valueUsd === null ? "?" : `$${p.valueUsd.toFixed(2)}`}`);
  console.log(`wakes: ${ws.length} (${ws.filter((w) => w.status === "failed").length} failed)`);
  const cs = calls.forAgent(a.id, 10);
  if (cs.length) console.log("calls:");
  for (const c of cs) {
    const g = marks.forCall(c.id).map((m) => `${m.horizon}:${m.verdict}`).join(" ");
    console.log(`  ${c.status === "open" ? "●" : "○"} long ${c.ticker} @ $${c.openPrice.toFixed(2)} — ${c.thesis.slice(0, 90)} ${g ? `[${g}]` : ""}`);
  }
  console.log("narrator:");
  for (const l of narrator.forAgent(a.id, key ? 20 : 5)) {
    console.log(`  ${new Date(l.at).toISOString().slice(5, 16)} ${l.evidence === "observed" ? "■" : "□"} ${l.line}`);
    if (l.inCharacter) console.log(`      ${a.persona?.name}: ${l.inCharacter}`);
  }
  if (key) {
    for (const p of posts.forAgent(a.id, { limit: 5 })) {
      console.log(`\n[${p.kind}] ${p.title ?? ""} — ${new Date(p.at).toISOString().slice(0, 16)}\n${p.body.slice(0, 1200)}`);
    }
  }
}
