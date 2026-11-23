import { agents, posts } from "../../src/store/db.js";
const a = agents.all().find((x) => x.ticker === (process.argv[2] ?? "SOCR").toUpperCase())!;
const p = posts.forAgent(a.id, { kind: (process.argv[3] ?? "eyes_on") as never, limit: 1 })[0];
console.log(`${p.title}\n(${p.body.split(/\s+/).length} words)\n\n${p.body}`);
