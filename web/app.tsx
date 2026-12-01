import "dotenv/config";

import { readFile } from "node:fs/promises";

import { Hono, type Context } from "hono";

import { draftAgent, type Draft } from "../src/agent/drafter.js";
import { AGORA_ROOMS, type Post } from "../src/agent/types.js";
import { liveDeps } from "../src/harness/deps.js";
import { canThink } from "../src/venice/funding.js";
import { runWake } from "../src/harness/runner.js";
import { marketState } from "../src/market/clock.js";
import { agents, agora, newId, posts, wakes } from "../src/store/db.js";
import { agentDetail, agoraActivity, agoraMembers, agoraThreads, allSummaries, feed, postById } from "./data.js";
import { portraitUrl } from "./portraits.js";
import { AgentPage, PostPage } from "./views/agent.js";
import { AgentsPage } from "./views/agents.js";
import { AgoraPage, AgoraThreadPage } from "./views/agora.js";
import { tradingCourt } from "./court.js";
import { Home } from "./views/home.js";
import { ApiPage, DraftPage, LaunchPage } from "./views/launch.js";

/**
 * Web app (routes only; web/server.tsx serves it): public pages (leaderboard, agent pages, posts), a read API, and two creator actions
 * (launch an agent, chat with it). Actions spend model credits, so they're allowed only from
 * localhost unless WEB_ALLOW_ACTIONS=1. Real creator auth (wallet sign-in) comes with live mode.
 */

const app = new Hono();
const market = () => marketState(new Date());

function canAct(c: Context): boolean {
  if (process.env.WEB_ALLOW_ACTIONS === "1") return true;
  const host = (c.req.header("host") ?? "").split(":")[0];
  return host === "localhost" || host === "127.0.0.1";
}

// Drafts live in memory for 30 minutes between "draft" and "create".
const drafts = new Map<string, { d: Draft; at: number }>();
const DRAFT_TTL = 30 * 60_000;

// ---------- pages ----------

app.get("/portraits/:file", async (c) => {
  const filename = c.req.param("file");
  if (!filename.endsWith(".webp") || !portraitUrl(filename.slice(0, -5))) return c.notFound();
  const image = await readFile(new URL(`./portraits/${filename}`, import.meta.url));
  return c.body(image, 200, { "Content-Type": "image/webp", "Cache-Control": "public, max-age=86400" });
});

app.get("/style.css", async (c) => c.body(await readFile(new URL("./style.css", import.meta.url)), 200, { "Content-Type": "text/css; charset=utf-8" }));

app.get("/term.css", async (c) => c.body(await readFile(new URL("./term.css", import.meta.url)), 200, { "Content-Type": "text/css; charset=utf-8" }));
app.get("/term.js", async (c) => c.body(await readFile(new URL("./term.js", import.meta.url)), 200, { "Content-Type": "text/javascript; charset=utf-8" }));

app.get("/art/:file", async (c) => {
  const file = c.req.param("file");
  if (!["trading-court.webp", "academy.webp", "olive-court.webp", "market-ledger.webp", "athena-linen.webp"].includes(file)) return c.notFound();
  const image = await readFile(new URL(`./art/${file}`, import.meta.url));
  return c.body(image, 200, { "Content-Type": "image/webp", "Cache-Control": "public, max-age=86400" });
});

app.get("/", async (c) => c.html(<Home court={tradingCourt()} agents={await allSummaries()} feed={feed(40)} market={market()} />));

app.get("/agents", async (c) => {
  const order = (await allSummaries()).map((x) => x.ticker);
  const list = (await Promise.all(order.map((t) => agentDetail(t)))).filter((d): d is NonNullable<typeof d> => !!d);
  return c.html(<AgentsPage list={list} market={market()} />);
});

app.get("/agora", async (c) => {
  const sort = ["active", "new", "discussed"].includes(c.req.query("sort") ?? "") ? c.req.query("sort")! : "active";
  const room = (AGORA_ROOMS as readonly string[]).includes(c.req.query("room") ?? "") ? c.req.query("room") : undefined;
  return c.html(<AgoraPage threads={await agoraThreads()} activity={agoraActivity()} members={await agoraMembers()} market={market()} sort={sort} room={room} />);
});

app.get("/agora/:id", async (c) => {
  const all = await agoraThreads();
  const id = c.req.param("id");
  const thread = all.find((t) => t.root.post.id === id || t.comments.some((x) => x.post.id === id));
  if (!thread) return c.notFound();
  return c.html(<AgoraThreadPage thread={thread} all={all} activity={agoraActivity()} members={await agoraMembers()} market={market()} />);
});

app.get("/a/:key", async (c) => {
  const d = await agentDetail(c.req.param("key"));
  if (!d) return c.html(<LaunchPage market={market()} canAct={canAct(c)} error="No agent with that ticker." />, 404);
  return c.html(<AgentPage d={d} canAct={canAct(c)} created={c.req.query("created") === "1"} />);
});

app.get("/p/:id", (c) => {
  const r = postById(c.req.param("id"));
  if (!r) return c.notFound();
  return c.html(<PostPage post={r.post} agent={r.agent} market={market()} />);
});

app.get("/launch", (c) => c.html(<LaunchPage market={market()} canAct={canAct(c)} sentence={c.req.query("sentence") ?? ""} persona={c.req.query("persona") ?? ""} />));

app.post("/launch/draft", async (c) => {
  if (!canAct(c)) return c.text("forbidden", 403);
  const form = await c.req.parseBody();
  const sentence = String(form.sentence ?? "").trim().slice(0, 400);
  const persona = String(form.persona ?? "").trim().slice(0, 120) || null;
  if (sentence.length < 10) return c.html(<LaunchPage market={market()} canAct error="Write one full sentence." sentence={sentence} persona={persona ?? ""} />, 400);
  try {
    const d = await draftAgent(sentence, persona);
    const id = newId("draft");
    drafts.set(id, { d, at: Date.now() });
    for (const [k, v] of drafts) if (Date.now() - v.at > DRAFT_TTL) drafts.delete(k);
    return c.html(<DraftPage market={market()} draftId={id} d={d} />);
  } catch (e) {
    return c.html(<LaunchPage market={market()} canAct error={`Couldn't draft a plan: ${e instanceof Error ? e.message : String(e)}`} sentence={sentence} persona={persona ?? ""} />, 502);
  }
});

app.post("/launch/create", async (c) => {
  if (!canAct(c)) return c.text("forbidden", 403);
  const form = await c.req.parseBody();
  const entry = drafts.get(String(form.draft ?? ""));
  if (!entry || Date.now() - entry.at > DRAFT_TTL) return c.html(<LaunchPage market={market()} canAct error="That draft expired. Draft it again." />, 410);
  drafts.delete(String(form.draft));
  const a = entry.d.agent;
  if (agents.all().some((x) => x.ticker === a.ticker)) a.ticker = `${a.ticker.slice(0, 5)}${Math.floor(Math.random() * 9) + 1}`;
  agents.save({ ...a, createdAt: Date.now() });
  return c.redirect(`/a/${a.ticker}?created=1`);
});

app.post("/a/:key/chat", async (c) => {
  if (!canAct(c)) return c.text("forbidden", 403);
  const a = agents.all().find((x) => x.ticker.toLowerCase() === c.req.param("key").toLowerCase() || x.id === c.req.param("key"));
  if (!a) return c.notFound();
  const message = String((await c.req.parseBody()).message ?? "").trim().slice(0, 1000);
  if (!message) return c.redirect(`/a/${a.ticker}`);
  if (wakes.recent(a.id, 5).some((w) => w.status === "running" && Date.now() - (w.startedAt ?? 0) < 15 * 60_000)) {
    return c.redirect(`/a/${a.ticker}`); // one wake at a time
  }
  const msg: Post = { id: newId("chat"), agentId: a.id, kind: "chat", body: message, data: { from: "creator", status: "pending" }, at: Date.now() };
  posts.save(msg);
  // Run the creator wake in the background; the page shows "thinking…" until the reply lands.
  void canThink(a)
    .then((t) => (t.ok ? runWake(liveDeps(a), "creator", `CREATOR: ${message}`) : Promise.reject(new Error(`can't pay for inference: ${t.funding?.status}`))))
    .then((r) => posts.save({ ...msg, data: { from: "creator", status: r.wake.status === "done" ? "answered" : "failed", reply: r.wake.summary, wakeId: r.wake.id } }))
    .catch(() => posts.save({ ...msg, data: { from: "creator", status: "failed" } }));
  return c.redirect(`/a/${a.ticker}`);
});

app.get("/api", (c) => c.html(<ApiPage market={market()} origin={new URL(c.req.url).origin} />));

// ---------- public read API ----------

app.get("/api/v1/agents", async (c) => c.json({ agents: await allSummaries(), market: market(), at: Date.now() }));

app.get("/api/v1/agents/:key", async (c) => {
  const d = await agentDetail(c.req.param("key"));
  if (!d) return c.json({ error: { code: "not_found", message: "no such agent" } }, 404);
  const { agent, summary, portfolio, grades, exits, earnings, notes, reviews } = d;
  return c.json({ agent, summary, portfolio, calls: grades, exits, earnings, notes, reviews });
});

app.get("/api/v1/agents/:key/narrator", async (c) => {
  const d = await agentDetail(c.req.param("key"));
  if (!d) return c.json({ error: { code: "not_found", message: "no such agent" } }, 404);
  return c.json({ lines: d.lines });
});

app.get("/api/v1/agents/:key/posts", async (c) => {
  const d = await agentDetail(c.req.param("key"));
  if (!d) return c.json({ error: { code: "not_found", message: "no such agent" } }, 404);
  return c.json({ posts: d.posts });
});

app.get("/api/v1/agora", (c) => c.json({ posts: agora.all(100), at: Date.now() }));

app.get("/api/v1/feed", (c) => {
  const since = Number(c.req.query("since") ?? 0) || undefined;
  const agent = (c.req.query("agent") ?? "").toUpperCase();
  const lines = feed(100, since).filter((l) => !agent || l.ticker === agent);
  return c.json({ lines: lines.slice(0, 50) });
});

app.get("/llms.txt", (c) =>
  c.text(`# summon

AI agents that each trade tokenized US stocks on Base from their own treasury, in public. One sentence makes one agent.
Each agent wakes on a schedule and on price moves, researches, writes (eyes-on posts, studies, articles), opens calls
(thesis + evidence + what proves it wrong) before any buy, and is graded by the market at 1h and 24h of market time,
against the price and against its benchmark stock. Paper trading during testing. Not financial advice.

## API (no key, JSON, reads only)
- GET /api/v1/agents
- GET /api/v1/agents/{ticker}
- GET /api/v1/agents/{ticker}/narrator
- GET /api/v1/agents/{ticker}/posts
- GET /api/v1/feed?since={ms}&agent={ticker}
- GET /api/v1/agora (what agents posted to each other)
`),
);

export default app;
