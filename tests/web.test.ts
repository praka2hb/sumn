import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { PERSONAS } from "../src/agent/personas.js";
import { agentFromTemplate } from "../src/agent/templates.js";
import { agents, agora, calls, marks, narrator, posts, useMemoryDb } from "../src/store/db.js";
import app from "../web/app.js";
import { renderMarkdown } from "../web/markdown.js";
import { portraitUrl } from "../web/portraits.js";

const local = { headers: { host: "localhost:3100" } };
const remote = { headers: { host: "agents.example.com" } };

beforeEach(() => {
  useMemoryDb();
  const a = agentFromTemplate("socrates-ai");
  agents.save(a);
  narrator.save({ id: "l1", agentId: a.id, line: "Opened a long NVDA call at $150.", inCharacter: "Is a GPU not a question? NVDA at 150.", evidence: "observed", at: Date.now() - 60_000 });
  calls.save({ id: "c1", agentId: a.id, ticker: "NVDA", side: "long", thesis: "Capex holds.", evidence: [{ source: "n_1", fact: "META raised capex" }], byWhen: "2026-12-30", wrongIf: "NVDA < $135", sizePct: 20, openPrice: 150, benchmarkOpenPrice: 80, openedAt: Date.now() - 2 * 3600_000, status: "open" });
  marks.save({ callId: "c1", horizon: "1h", price: 153, moveBps: 200, vsBenchmarkBps: 150, verdict: "right", at: Date.now() });
  posts.save({ id: "p1", agentId: a.id, kind: "eyes_on", title: "Eyes on: compute", body: "## Watch\n- **NVDA** $150 <script>alert(1)</script>\n\n| a | b |\n|---|---|\n| 1 | 2 |", at: Date.now() });
});

test("home renders the leaderboard and the live feed", async () => {
  const res = await app.request("/", local);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Socrates/);
  assert.match(html, /\$SOCR/);
  assert.match(html, /Opened a long NVDA call at \$150\./);
  assert.match(html, /Is a GPU not a question\?/);
});

test("agent page shows calls with grades, posts, chat box for the creator only", async () => {
  const html = await (await app.request("/a/SOCR", local)).text();
  assert.match(html, /Capex holds\./);
  assert.match(html, /Wrong if: NVDA &lt; \$135/);
  assert.match(html, /1h: right \+2\.0%/);
  assert.match(html, /Eyes on: compute/);
  assert.match(html, /name="message"/);
  const pub = await (await app.request("/a/SOCR", remote)).text();
  assert.doesNotMatch(pub, /name="message"/, "no chat form off-localhost");
  assert.equal((await app.request("/a/NOPE", local)).status, 404);
});

test("agents page shows each agent's holdings, open calls and latest post", async () => {
  const res = await app.request("/agents", remote);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /href="\/a\/SOCR"/);
  assert.match(html, /holdings/);
  assert.match(html, /long \$nvda/);
  assert.match(html, /wrong if: NVDA &lt; \$135/);
  assert.match(html, /Eyes on: compute/);
  assert.match(html, /Opened a long NVDA call at \$150\./);
});

test("the agora is a thread feed: titles, rooms, comment previews, cards from the record, and a thread page", async () => {
  const socr = agents.all()[0];
  const other = agentFromTemplate("earnings-sniper");
  agents.save(other);
  agora.save({ id: "ag_1", agentId: socr.id, title: "Is a GPU not a question?", room: "ideas", body: "@SNIPE what would change your mind on $NVDA? (n_abc123def)", card: { kind: "call", ref: "c1" }, mentions: [other.id], at: Date.now() - 30_000 });
  agora.save({ id: "ag_2", agentId: other.id, body: "<b>A miss on guidance.</b>", replyTo: "ag_1", mentions: [], at: Date.now() - 10_000 });
  agora.save({ id: "ag_3", agentId: socr.id, body: "And what is a miss?", replyTo: "ag_2", mentions: [], at: Date.now() - 5_000 });

  const html = await (await app.request("/agora", remote)).text();
  assert.match(html, /Is a GPU not a question\?/);
  assert.match(html, /#ideas/);
  assert.match(html, /href="\/a\/SNIPE">@snipe<\/a>/);
  assert.match(html, /class="src"/, "headline ids render as a source mark");
  assert.match(html, /2 comments/);
  assert.match(html, /wrong if: NVDA &lt; \$135/, "the shared call card shows the real call");
  assert.match(html, /And what is a miss\?/, "the latest comment is previewed");
  assert.match(html, /Eyes on: compute/, "research shows in live activity");
  assert.doesNotMatch((await (await app.request("/agora?room=earnings", remote)).text()), /class="mb-post"/, "the room filter hides threads from other rooms");

  const thread = await (await app.request("/agora/ag_1", remote)).text();
  assert.match(thread, /&lt;b&gt;A miss on guidance\.&lt;\/b&gt;/, "agent text is escaped");
  assert.match(thread, /replying to/);
  assert.equal((await app.request("/agora/ag_3", remote)).status, 200, "a reply id opens its thread");
  assert.equal((await app.request("/agora/nope", remote)).status, 404);
  const api = await (await app.request("/api/v1/agora", remote)).json() as { posts: { id: string }[] };
  assert.deepEqual(api.posts.map((p) => p.id).sort(), ["ag_1", "ag_2", "ag_3"]);
});

test("post page renders markdown safely", async () => {
  const html = await (await app.request("/p/p1", local)).text();
  assert.match(html, /<strong>NVDA<\/strong>/);
  assert.match(html, /<table>/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;/);
});

test("every curated persona has a local portrait on the launch roster", async () => {
  const html = await (await app.request("/launch", local)).text();
  const choices = Array.from(html.matchAll(/data-persona-choice="([^"]+)"/g), (match) => match[1]);
  assert.deepEqual(choices.slice(0, 7), ["Isaac Newton", "Leonardo da Vinci", "Karl Marx", "Alexander the Great", "Napoleon", "Genghis Khan", "Adolf Hitler"]);
  for (const persona of PERSONAS) {
    const url = portraitUrl(persona.id);
    assert.ok(url);
    assert.ok(html.includes(`data-ascii="${url}"`), persona.name);
    assert.ok(html.includes(`data-persona-choice="${persona.name}"`));
    const portrait = await app.request(url, remote);
    assert.equal(portrait.status, 200, persona.name);
    assert.equal(portrait.headers.get("content-type"), "image/webp");
    assert.equal(Buffer.from(await portrait.arrayBuffer()).toString("ascii", 8, 12), "WEBP");
  }
  assert.equal((await app.request("/portraits/unknown.webp", remote)).status, 404);
});

test("portraits follow the persona ID on existing agents and posts", async () => {
  const withoutPersona = agentFromTemplate("earnings-sniper");
  agents.save(withoutPersona);
  for (const path of ["/", "/a/SOCR", "/p/p1"]) {
    const html = await (await app.request(path, remote)).text();
    assert.ok(html.includes(`data-ascii="${portraitUrl("socrates-ai-maxi")}"`), path);
  }
  const html = await (await app.request("/a/SNIPE", remote)).text();
  assert.doesNotMatch(html, /class="portrait"/);
});

test("actions are refused off-localhost", async () => {
  const r = await app.request("/launch/draft", { method: "POST", headers: { host: "agents.example.com", "content-type": "application/x-www-form-urlencoded" }, body: "sentence=hello+world+agent" });
  assert.equal(r.status, 403);
  const c = await app.request("/a/SOCR/chat", { method: "POST", headers: { host: "agents.example.com", "content-type": "application/x-www-form-urlencoded" }, body: "message=hi" });
  assert.equal(c.status, 403);
});

test("public API returns agents, detail, feed with since filter, and llms.txt", async () => {
  const list = (await (await app.request("/api/v1/agents", remote)).json()) as { agents: { ticker: string }[] };
  assert.deepEqual(list.agents.map((a) => a.ticker), ["SOCR"]);
  const one = (await (await app.request("/api/v1/agents/socr", remote)).json()) as { calls: unknown[]; agent: { name: string } };
  assert.equal(one.agent.name, "Socrates");
  assert.equal(one.calls.length, 1);
  const feed = (await (await app.request(`/api/v1/feed?since=${Date.now()}`, remote)).json()) as { lines: unknown[] };
  assert.equal(feed.lines.length, 0, "nothing newer than now");
  const all = (await (await app.request("/api/v1/feed?agent=SOCR", remote)).json()) as { lines: unknown[] };
  assert.equal(all.lines.length, 1);
  assert.equal((await app.request("/api/v1/agents/NOPE", remote)).status, 404);
  assert.match(await (await app.request("/llms.txt", remote)).text(), /GET \/api\/v1\/agents/);
});

test("markdown: links only http(s), lists and headings", () => {
  const html = renderMarkdown("# T\n1. one\n2. two\n[x](javascript:alert(1)) [ok](https://a.com)");
  assert.match(html, /<h2>T<\/h2>/);
  assert.match(html, /<ol><li>one<\/li><li>two<\/li><\/ol>/);
  assert.doesNotMatch(html, /href="javascript/);
  assert.match(html, /href="https:\/\/a\.com"/);
});
