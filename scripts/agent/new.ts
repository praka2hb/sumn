/**
 * Draft an agent from one sentence (one cheap model call), review it, then save with --save.
 *   pnpm agent:new "Trade the memory cycle around Micron and SK hynix earnings"
 *   pnpm agent:new "Own the space economy" --persona "a pirate captain" --save
 */
import "dotenv/config";

import { draftAgent } from "../../src/agent/drafter.js";
import { agents } from "../../src/store/db.js";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : null;
};
const sentence = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--persona");
if (!sentence) {
  console.log('usage: pnpm agent:new "<one sentence>" [--persona "<character>"] [--save]');
  process.exit(1);
}

const d = await draftAgent(sentence, flag("persona"));
const a = d.agent;
console.log(`\n${a.name} ($${a.ticker})\nmission: ${a.mission}`);
console.log(`scope: ${a.scope.join(", ")} · benchmark ${a.benchmark}`);
console.log(`rules: max ${a.rules.maxPositionPct}%/stock, ${a.rules.maxOpenPositions ?? "no limit on"} positions, holding ${a.rules.holdingStyle}, reserve ${a.rules.reservePct}%`);
console.log(`persona: ${a.persona ? `${a.persona.name} — ${a.persona.twist} (arc: ${a.persona.arc.good} / ${a.persona.arc.bad})` : "none"}`);
for (const u of d.unavailable) console.log(`unavailable: ${u.wanted} — ${u.reason}${u.substitute ? ` (using ${u.substitute})` : ""}`);
for (const w of d.warnings) console.log(`warning: ${w}`);
for (const q of d.firstQuestions) console.log(`first question: ${q}`);

if (args.includes("--save")) {
  agents.save(a);
  console.log(`\nsaved: id=${a.id}`);
} else {
  console.log("\n(not saved; add --save to create it)");
}
