/**
 * Create a paper-trading agent from a template.
 *   pnpm agent:create earnings-sniper
 *   pnpm agent:create socrates-ai
 *   pnpm agent:create napoleon-space
 */
import { TEMPLATES, agentFromTemplate, type TemplateId } from "../../src/agent/templates.js";
import { agents } from "../../src/store/db.js";

const id = process.argv[2] as TemplateId;
if (!id || !(id in TEMPLATES)) {
  console.log(`usage: pnpm agent:create <${Object.keys(TEMPLATES).join("|")}>`);
  process.exit(1);
}
const a = agentFromTemplate(id);
agents.save(a);
console.log(`created ${a.name} ($${a.ticker}) id=${a.id}\n  scope ${a.scope.join(", ")} · benchmark ${a.benchmark} · persona ${a.persona?.name ?? "none"} · mode ${a.mode}`);
