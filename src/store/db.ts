import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type { Agent, AgoraPost, ArmedExit, Expense, Call, EarningsEvent, Mark, NarratorLine, Post, Review, Trade, Wake } from "../agent/types.js";

/**
 * Local store (Node's built-in SQLite). Each record kind is a table of JSON documents with a few indexed
 * columns. Swap for Supabase later behind the same functions.
 */

type Kind = "agents" | "wakes" | "calls" | "marks" | "trades" | "posts" | "narrator" | "transcripts" | "events" | "reviews" | "exits" | "expenses" | "agora";

let db: DatabaseSync | null = null;

export function openDb(path = process.env.AGENT_DB_PATH || ".state/agents.db"): DatabaseSync {
  if (db) return db;
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL;`);
  for (const t of ["agents", "wakes", "calls", "marks", "trades", "posts", "narrator", "transcripts", "events", "reviews", "exits", "expenses", "agora"] as Kind[]) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${t} (id TEXT PRIMARY KEY, agent_id TEXT, at INTEGER, doc TEXT NOT NULL)`);
    db.exec(`CREATE INDEX IF NOT EXISTS ${t}_agent_at ON ${t}(agent_id, at)`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS notes (agent_id TEXT, doc TEXT, rev INTEGER, body TEXT, reason TEXT, at INTEGER,
           PRIMARY KEY (agent_id, doc, rev))`);
  db.exec(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)`);
  return db;
}

/** For tests: use a fresh in-memory database. */
export function useMemoryDb(): DatabaseSync {
  db = null;
  return openDb(":memory:");
}

export const newId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

function put<T extends { id: string }>(kind: Kind, doc: T, agentId: string | undefined, at: number): T {
  openDb()
    .prepare(`INSERT INTO ${kind} (id, agent_id, at, doc) VALUES (?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET agent_id = excluded.agent_id, at = excluded.at, doc = excluded.doc`)
    .run(doc.id, agentId ?? null, at, JSON.stringify(doc));
  return doc;
}

function get<T>(kind: Kind, id: string): T | null {
  const row = openDb().prepare(`SELECT doc FROM ${kind} WHERE id = ?`).get(id) as { doc: string } | undefined;
  return row ? (JSON.parse(row.doc) as T) : null;
}

function list<T>(kind: Kind, agentId: string | null, opts: { since?: number; limit?: number; desc?: boolean } = {}): T[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (agentId) {
    where.push("agent_id = ?");
    args.push(agentId);
  }
  if (opts.since !== undefined) {
    where.push("at >= ?");
    args.push(opts.since);
  }
  const sql = `SELECT doc FROM ${kind} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
               ORDER BY at ${opts.desc === false ? "ASC" : "DESC"} LIMIT ${opts.limit ?? 200}`;
  return (openDb().prepare(sql).all(...args) as { doc: string }[]).map((r) => JSON.parse(r.doc) as T);
}

// ---- typed accessors ----

export const agents = {
  save: (a: Agent) => put("agents", a, a.id, a.createdAt),
  get: (id: string) => get<Agent>("agents", id),
  all: () => list<Agent>("agents", null, { limit: 1000 }),
};

export const wakes = {
  save: (w: Wake) => put("wakes", w, w.agentId, w.startedAt ?? Date.now()),
  get: (id: string) => get<Wake>("wakes", id),
  recent: (agentId: string, limit = 50) => list<Wake>("wakes", agentId, { limit }),
};

export const calls = {
  save: (c: Call) => put("calls", c, c.agentId, c.openedAt),
  get: (id: string) => get<Call>("calls", id),
  forAgent: (agentId: string, limit = 100) => list<Call>("calls", agentId, { limit }),
  open: (agentId: string) => list<Call>("calls", agentId, { limit: 500 }).filter((c) => c.status === "open"),
  allOpenOrRecent: (since: number) => list<Call>("calls", null, { limit: 5000 }).filter((c) => c.status === "open" || (c.closedAt ?? 0) >= since),
};

export const marks = {
  save: (m: Mark) => put("marks", { ...m, id: `${m.callId}:${m.horizon}` }, undefined, m.at),
  forCall: (callId: string) =>
    (openDb().prepare(`SELECT doc FROM marks WHERE id LIKE ?`).all(`${callId}:%`) as { doc: string }[]).map((r) => JSON.parse(r.doc) as Mark),
};

export const trades = {
  save: (t: Trade) => put("trades", t, t.agentId, t.at),
  forAgent: (agentId: string, limit = 200) => list<Trade>("trades", agentId, { limit }),
};

export const posts = {
  save: (p: Post) => put("posts", p, p.agentId, p.at),
  forAgent: (agentId: string, opts: { limit?: number; kind?: Post["kind"] } = {}) =>
    list<Post>("posts", agentId, { limit: opts.kind ? 500 : (opts.limit ?? 50) })
      .filter((p) => !opts.kind || p.kind === opts.kind)
      .slice(0, opts.limit ?? 50),
};

export const narrator = {
  save: (n: NarratorLine) => put("narrator", n, n.agentId, n.at),
  forAgent: (agentId: string, limit = 50) => list<NarratorLine>("narrator", agentId, { limit }),
  all: (limit = 100) => list<NarratorLine>("narrator", null, { limit }),
};

export const transcripts = {
  save: (wakeId: string, agentId: string, messages: unknown) =>
    put("transcripts", { id: wakeId, messages }, agentId, Date.now()),
  get: (wakeId: string) => get<{ id: string; messages: unknown }>("transcripts", wakeId),
};

/** Notes: documents with numbered revisions. Revisions are never deleted. */
export const notes = {
  current(agentId: string): Record<string, { body: string; rev: number }> {
    const rows = openDb()
      .prepare(`SELECT doc, body, rev FROM notes n WHERE agent_id = ? AND rev = (SELECT MAX(rev) FROM notes WHERE agent_id = n.agent_id AND doc = n.doc)`)
      .all(agentId) as { doc: string; body: string; rev: number }[];
    return Object.fromEntries(rows.map((r) => [r.doc, { body: r.body, rev: r.rev }]));
  },
  revise(agentId: string, doc: string, body: string, reason: string, at = Date.now()): number {
    const cur = openDb().prepare(`SELECT MAX(rev) AS rev FROM notes WHERE agent_id = ? AND doc = ?`).get(agentId, doc) as { rev: number | null };
    const rev = (cur.rev ?? 0) + 1;
    openDb().prepare(`INSERT INTO notes (agent_id, doc, rev, body, reason, at) VALUES (?, ?, ?, ?, ?, ?)`).run(agentId, doc, rev, body, reason, at);
    return rev;
  },
};

export const kv = {
  get: <T>(k: string): T | null => {
    const r = openDb().prepare(`SELECT v FROM kv WHERE k = ?`).get(k) as { v: string } | undefined;
    return r ? (JSON.parse(r.v) as T) : null;
  },
  set: (k: string, v: unknown) => openDb().prepare(`INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`).run(k, JSON.stringify(v)),
};

/** Earnings calendar, shared by all agents. One row per ticker + report date. */
export const events = {
  save: (e: EarningsEvent) => put("events", e, undefined, Date.parse(`${e.date}T12:00:00Z`)),
  upcoming: (tickers: string[], fromDate: string, days = 45) => {
    const end = new Date(Date.parse(`${fromDate}T00:00:00Z`) + days * 86400_000).toISOString().slice(0, 10);
    const set = new Set(tickers.map((t) => t.toUpperCase()));
    return list<EarningsEvent>("events", null, { limit: 5000, desc: false }).filter((e) => set.has(e.ticker) && e.date >= fromDate && e.date <= end);
  },
  forTickers: (tickers: string[]) => {
    const set = new Set(tickers.map((t) => t.toUpperCase()));
    return list<EarningsEvent>("events", null, { limit: 5000, desc: false }).filter((e) => set.has(e.ticker));
  },
};

/** Reviews of skipped signals and exits at 24h / 7d / 30d. */
export const reviews = {
  save: (r: Review) => put("reviews", r, r.agentId, r.at),
  forAgent: (agentId: string, limit = 100) => list<Review>("reviews", agentId, { limit }),
  has: (id: string) => get<Review>("reviews", id) !== null,
};

/** Armed exits (stop / take-profit), checked by code every tick without the model. */
export const exits = {
  save: (x: ArmedExit) => put("exits", x, x.agentId, x.armedAt),
  active: (agentId?: string) => list<ArmedExit>("exits", agentId ?? null, { limit: 2000 }).filter((x) => x.status === "armed"),
};

/** Operating costs (inference top-ups), paid from the treasury. */
export const expenses = {
  save: (e: Expense) => put("expenses", e, e.agentId, e.at),
  forAgent: (agentId: string, limit = 500) => list<Expense>("expenses", agentId, { limit }),
};

export const agora = {
  save: (p: AgoraPost) => put("agora", p, p.agentId, p.at),
  byId: (id: string) => get<AgoraPost>("agora", id),
  all: (limit = 100) => list<AgoraPost>("agora", null, { limit }),
  forAgent: (agentId: string, limit = 50) => list<AgoraPost>("agora", agentId, { limit }),
  repliesTo: (id: string) => list<AgoraPost>("agora", null, { limit: 500 }).filter((p) => p.replyTo === id).reverse(),
};
