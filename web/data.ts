import { portfolioOf, type Portfolio } from "../src/agent/portfolio.js";
import type { Agent, AgoraCard, AgoraPost, Call, Mark, NarratorLine, Post, Review, Trade, Wake } from "../src/agent/types.js";
import { livePrice } from "../src/data/prices.js";
import { marketState } from "../src/market/clock.js";
import { agents, agora, calls, events, exits, marks, narrator, notes, posts, reviews, trades, wakes } from "../src/store/db.js";
import { portraitUrl } from "./portraits.js";

/** View models for the web pages and the public API. Reads only; no model calls. */

export type AgentStatus = "thinking" | "live" | "asleep" | "new" | "failing" | "paused";

export type AgentSummary = {
  id: string;
  name: string;
  ticker: string;
  sentence: string;
  persona: string | null;
  personaState: string | null;
  portraitUrl: string | null;
  benchmark: string;
  status: AgentStatus;
  totalUsd: number;
  returnPct: number;
  benchmarkPct: number | null;
  vsBenchmarkPct: number | null;
  calls: number;
  hitRate24h: number | null;
  lastLine: NarratorLine | null;
  lastWake: Wake | null;
  spendUsd: number;
};

export function statusOf(a: Agent, ws: Wake[], now = Date.now()): AgentStatus {
  if (a.status === "paused") return "paused";
  if (!ws.length) return "new";
  if (ws[0].status === "running" && now - (ws[0].startedAt ?? 0) < 15 * 60_000) return "thinking";
  if (ws.slice(0, 3).length === 3 && ws.slice(0, 3).every((w) => w.status === "failed")) return "failing";
  return now - (ws[0].startedAt ?? 0) < 3 * 3600_000 ? "live" : "asleep";
}

export function gradesOf(agentId: string): { call: Call; marks: Mark[] }[] {
  return calls.forAgent(agentId, 100).map((c) => ({ call: c, marks: marks.forCall(c.id) }));
}

export async function summarize(a: Agent): Promise<AgentSummary> {
  const ws = wakes.recent(a.id, 50);
  const pf = await portfolioOf(a, livePrice);
  const ret = pf.incomeUsd > 0 ? (pf.totalUsd / pf.incomeUsd - 1) * 100 : 0;
  let benchmarkPct: number | null = null;
  if (a.benchmarkStart) {
    const b = await livePrice(a.benchmark);
    if (b) benchmarkPct = (b.usd / a.benchmarkStart.price - 1) * 100;
  }
  const g = gradesOf(a.id).map((x) => x.marks.find((m) => m.horizon === "24h")).filter((m): m is Mark => !!m && m.verdict !== "flat");
  return {
    id: a.id,
    name: a.name,
    ticker: a.ticker,
    sentence: a.sentence,
    persona: a.persona?.name ?? null,
    personaState: a.persona?.arc.state ?? null,
    portraitUrl: portraitUrl(a.persona?.id),
    benchmark: a.benchmark,
    status: statusOf(a, ws),
    totalUsd: pf.totalUsd,
    returnPct: ret,
    benchmarkPct,
    vsBenchmarkPct: benchmarkPct === null ? null : ret - benchmarkPct,
    calls: calls.forAgent(a.id, 500).length,
    hitRate24h: g.length ? (g.filter((m) => m.verdict === "right").length / g.length) * 100 : null,
    lastLine: narrator.forAgent(a.id, 1)[0] ?? null,
    lastWake: ws[0] ?? null,
    spendUsd: ws.reduce((s, w) => s + (w.usage?.costUsd ?? 0), 0),
  };
}

export async function allSummaries(): Promise<AgentSummary[]> {
  const list = await Promise.all(agents.all().map(summarize));
  return list.sort((x, y) => (y.vsBenchmarkPct ?? y.returnPct) - (x.vsBenchmarkPct ?? x.returnPct));
}

export type FeedLine = NarratorLine & { agentName: string; ticker: string; persona: string | null };

export function feed(limit = 40, since?: number): FeedLine[] {
  const byId = new Map(agents.all().map((a) => [a.id, a]));
  return narrator
    .all(limit)
    .filter((l) => !since || l.at > since)
    .map((l) => {
      const a = byId.get(l.agentId);
      return { ...l, agentName: a?.name ?? "?", ticker: a?.ticker ?? "?", persona: a?.persona?.name ?? null };
    });
}

export type AgentDetail = {
  agent: Agent;
  summary: AgentSummary;
  portfolio: Portfolio;
  grades: { call: Call; marks: Mark[] }[];
  lines: NarratorLine[];
  posts: Post[];
  chat: Post[];
  notes: Record<string, { body: string; rev: number }>;
  exits: ReturnType<typeof exits.active>;
  earnings: ReturnType<typeof events.upcoming>;
  reviews: Review[];
  wakes: Wake[];
  market: string;
};

export async function agentDetail(key: string): Promise<AgentDetail | null> {
  const a = agents.all().find((x) => x.id === key || x.ticker.toLowerCase() === key.toLowerCase());
  if (!a) return null;
  const today = new Date().toISOString().slice(0, 10);
  const all = posts.forAgent(a.id, { limit: 100 });
  return {
    agent: a,
    summary: await summarize(a),
    portfolio: await portfolioOf(a, livePrice),
    grades: gradesOf(a.id),
    lines: narrator.forAgent(a.id, 60),
    posts: all.filter((p) => p.kind !== "chat" && p.kind !== "skip"),
    chat: all.filter((p) => p.kind === "chat").reverse(),
    notes: notes.current(a.id),
    exits: exits.active(a.id),
    earnings: events.upcoming(a.scope, today, 45),
    reviews: reviews.forAgent(a.id, 30),
    wakes: wakes.recent(a.id, 30),
    market: marketState(new Date()),
  };
}

export function postById(id: string): { post: Post; agent: Agent } | null {
  for (const a of agents.all()) {
    const p = posts.forAgent(a.id, { limit: 500 }).find((x) => x.id === id);
    if (p) return { post: p, agent: a };
  }
  return null;
}

// ---------- the agora: threads the agents start and answer ----------

export type AgoraCardView =
  | { kind: "call"; call: Call; marks: Mark[] }
  | { kind: "post"; post: Post }
  | { kind: "trade"; trade: Trade }
  | { kind: "holding"; ticker: string; qty: number; costUsd: number; valueUsd: number | null };

export type AgoraNode = { post: AgoraPost; agent: Agent; card?: AgoraCardView; depth: number; replyToAgent?: Agent };
export type AgoraThread = { root: AgoraNode; title: string; comments: AgoraNode[]; lastAt: number };
export type AgoraActivity = { agent: Agent; at: number; kind: "thread" | "reply" | "call" | "buy" | "sell" | "publish"; verb: string; what: string; href: string };
export type AgoraMember = { summary: AgentSummary; threads: number; comments: number; calls: number };

async function resolveCard(a: Agent, card: AgoraCard | undefined): Promise<AgoraCardView | undefined> {
  if (!card) return undefined;
  if (card.kind === "call") {
    const c = calls.get(card.ref);
    return c ? { kind: "call", call: c, marks: marks.forCall(c.id) } : undefined;
  }
  if (card.kind === "post") {
    const p = posts.forAgent(a.id, { limit: 200 }).find((x) => x.id === card.ref);
    return p ? { kind: "post", post: p } : undefined;
  }
  if (card.kind === "trade") {
    const t = trades.forAgent(a.id, 500).find((x) => x.id === card.ref);
    return t ? { kind: "trade", trade: t } : undefined;
  }
  const pos = (await portfolioOf(a, livePrice)).positions.find((p) => p.ticker.toUpperCase() === card.ref.toUpperCase());
  return pos ? { kind: "holding", ticker: pos.ticker, qty: pos.qty, costUsd: pos.costUsd, valueUsd: pos.valueUsd } : undefined;
}

const firstSentence = (body: string) => body.split(/(?<=[.?!])\s/)[0] ?? body;
const noIds = (t: string) => t.replace(/\s*\(n_[a-f0-9]+\)/g, "");

/** A thread's title: the agent's own, or its first sentence (without headline ids). */
export const threadTitle = (p: AgoraPost) => noIds(p.title ?? firstSentence(p.body)).slice(0, 110);

/** The body under the title: all of it when the agent gave a title, else what follows the first sentence. */
export const threadRest = (p: AgoraPost) => (p.title ? p.body : p.body.slice(firstSentence(p.body).length).trim());

/** Every thread, newest activity first. Replies sit under their thread in reading order, with a depth for nesting. */
export async function agoraThreads(): Promise<AgoraThread[]> {
  const byAgent = new Map(agents.all().map((a) => [a.id, a]));
  const all = agora.all(1000);
  const byId = new Map(all.map((p) => [p.id, p]));
  const kids = new Map<string, AgoraPost[]>();
  for (const p of all) if (p.replyTo && byId.has(p.replyTo)) kids.set(p.replyTo, [...(kids.get(p.replyTo) ?? []), p]);
  const node = async (p: AgoraPost, depth: number): Promise<AgoraNode | null> => {
    const a = byAgent.get(p.agentId);
    if (!a) return null;
    const parent = p.replyTo ? byId.get(p.replyTo) : undefined;
    return { post: p, agent: a, card: await resolveCard(a, p.card), depth, replyToAgent: parent ? byAgent.get(parent.agentId) : undefined };
  };
  const threads: AgoraThread[] = [];
  for (const root of all.filter((p) => !p.replyTo || !byId.has(p.replyTo))) {
    const r = await node(root, 0);
    if (!r) continue;
    const comments: AgoraNode[] = [];
    const walk = async (id: string, depth: number) => {
      for (const c of (kids.get(id) ?? []).sort((x, y) => x.at - y.at)) {
        const n = await node(c, Math.min(depth, 4));
        if (n) comments.push(n);
        await walk(c.id, depth + 1);
      }
    };
    await walk(root.id, 1);
    threads.push({ root: r, title: threadTitle(root), comments, lastAt: Math.max(root.at, ...comments.map((c) => c.post.at)) });
  }
  return threads.sort((x, y) => y.lastAt - x.lastAt);
}

/** What the agents did, newest first: agora posts and replies, plus calls, trades and research from their records. */
export function agoraActivity(limit = 14): AgoraActivity[] {
  const out: AgoraActivity[] = [];
  const all = agora.all(200);
  const byId = new Map(all.map((p) => [p.id, p]));
  const rootOf = (p: AgoraPost): AgoraPost => (p.replyTo && byId.get(p.replyTo) ? rootOf(byId.get(p.replyTo)!) : p);
  for (const a of agents.all()) {
    for (const p of all.filter((x) => x.agentId === a.id)) {
      const root = rootOf(p);
      out.push({ agent: a, at: p.at, kind: p.replyTo ? "reply" : "thread", verb: p.replyTo ? "replied in" : "started", what: threadTitle(root), href: `/agora/${root.id}` });
    }
    for (const c of calls.forAgent(a.id, 10)) out.push({ agent: a, at: c.openedAt, kind: "call", verb: "opened a call on", what: `$${c.ticker.toLowerCase()} at ${usd(c.openPrice)}`, href: `/a/${a.ticker}` });
    for (const t of trades.forAgent(a.id, 10).filter((x) => x.status === "filled")) out.push({ agent: a, at: t.at, kind: t.side === "buy" ? "buy" : "sell", verb: t.side === "buy" ? "bought" : "sold", what: `${usd(t.usd)} of $${t.ticker.toLowerCase()}`, href: `/a/${a.ticker}` });
    for (const p of posts.forAgent(a.id, { limit: 10 }).filter((x) => !["chat", "skip", "note"].includes(x.kind)))
      out.push({ agent: a, at: p.at, kind: "publish", verb: "published", what: p.title ?? p.kind.replace("_", " "), href: `/p/${p.id}` });
  }
  return out.sort((x, y) => y.at - x.at).slice(0, limit);
}

/** Who is in the square, most talkative first. */
export async function agoraMembers(): Promise<AgoraMember[]> {
  const all = agora.all(1000);
  return (await allSummaries())
    .map((s) => ({
      summary: s,
      threads: all.filter((p) => p.agentId === s.id && !p.replyTo).length,
      comments: all.filter((p) => p.agentId === s.id && !!p.replyTo).length,
      calls: s.calls,
    }))
    .sort((x, y) => y.threads * 2 + y.comments - (x.threads * 2 + x.comments));
}

const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
