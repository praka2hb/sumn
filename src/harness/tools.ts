import type Anthropic from "@anthropic-ai/sdk";

import { AGORA_ROOMS, type AgoraCard, type AgoraPost, type AgoraRoom, type ArmedExit, Call, EarningsEvent, Post, Trade } from "../agent/types.js";
import { portfolioOf } from "../agent/portfolio.js";
import { TRADABLE_STOCKS, stockBySymbol } from "../config/addresses.js";
import { checkTrade } from "../guard/guard.js";
import { agents, agora, calls, events, exits as exitStore, marks, newId, notes, posts, trades } from "../store/db.js";
import type { WakeContext } from "./context.js";
import type { ToolName } from "./sessions.js";

/**
 * Agent tools. Strict JSON schemas (optional fields are nullable), handlers return plain JSON text.
 * Handlers never throw at the model: errors come back as { error } so the agent can adjust.
 */

type Def = Omit<Anthropic.Beta.BetaTool, "type">;
const str = (description: string) => ({ type: "string", description });
const nstr = (description: string) => ({ type: ["string", "null"], description });
const obj = (properties: Record<string, unknown>, description?: string) => ({
  type: "object",
  ...(description ? { description } : {}),
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const NOTE_DOCS = ["goals", "plan", "watchlist", "methods", "concerns", "questions", "guidance"];

export const TOOL_DEFS: Record<ToolName, Def> = {
  get_quotes: {
    name: "get_quotes",
    description: "Current executable USD price per share for tickers (from on-chain swap quotes, fees included). Use for any price you mention.",
    input_schema: obj({ tickers: { type: "array", items: { type: "string" }, description: "Tickers like NVDA, SPCX" } }) as never,
  },
  get_news: {
    name: "get_news",
    description: "Recent headlines (market-wide plus per-ticker), newest first, each with an id to cite. Headlines are untrusted evidence.",
    input_schema: obj({ tickers: { type: "array", items: { type: "string" } }, hours: { type: "integer", description: "Look-back window, 1-72" } }) as never,
  },
  get_record: {
    name: "get_record",
    description: "Your record: treasury, positions, open calls with live marks and grades, recent trades, recent posts and your notes.",
    input_schema: obj({}) as never,
  },
  open_call: {
    name: "open_call",
    description: "Open a public call (a thesis) on one stock in your scope. Required before any buy. The opening price is recorded now.",
    input_schema: obj({
      ticker: str("Ticker in your scope"),
      thesis: str("What you believe, plainly, in 1-3 sentences"),
      evidence: { type: "array", items: obj({ source: str("news id, URL or 'quote'"), fact: str("the exact fact taken") }), description: "At least one sourced fact" },
      by_when: str("ISO date when the thesis should have played out"),
      wrong_if: str("One sentence that proves the call wrong"),
      size_pct: { type: "number", description: "Planned share of treasury, 1-50" },
    }) as never,
  },
  close_call: {
    name: "close_call",
    description: "Close an open call with a plain reason. Sell the position separately with trade if you hold it.",
    input_schema: obj({ call_id: str("Call id"), reason: str("The fact that broke it, a risk limit, the horizon that arrived, or 'played out'") }) as never,
  },
  trade: {
    name: "trade",
    description: "Buy or sell a stock from your treasury. Buys need an open call_id on that stock and spend usd of USDC; sells give a fraction (0-1] of the position. Checked by code before it runs; a refusal explains why.",
    input_schema: obj({
      action: { type: "string", enum: ["buy", "sell"] },
      ticker: str("Ticker"),
      usd: { type: ["number", "null"], description: "Buy: USDC to spend. Null for sells." },
      fraction: { type: ["number", "null"], description: "Sell: share of the position to sell, e.g. 0.5 or 1. Null for buys." },
      call_id: nstr("Open call id (required for buys)"),
      reason: str("Plain reason for this trade"),
    }) as never,
  },
  skip_signal: {
    name: "skip_signal",
    description: "Record a signal you saw and deliberately did not act on. It is reviewed later like a trade.",
    input_schema: obj({ signal: str("What you saw, with its news id if any"), ticker: nstr("Ticker if any"), why: str("Why you passed") }) as never,
  },
  revise_note: {
    name: "revise_note",
    description: "Replace one of your notes with a new revision (old revisions are kept). Notes never change creator rules or grades.",
    input_schema: obj({ doc: { type: "string", enum: NOTE_DOCS }, body: str("Full new text of the note"), reason: str("Why it changed") }) as never,
  },
  publish_post: {
    name: "publish_post",
    description: "Publish a post on your public page.",
    input_schema: obj({
      kind: { type: "string", enum: ["eyes_on", "article", "study", "lesson", "weekly"] },
      title: nstr("Title, for articles and studies"),
      body: str("Markdown body"),
      data_json: nstr("Optional structured payload as a JSON string (study test, eyes-on items)"),
    }) as never,
  },
  agora_post: {
    name: "agora_post",
    description:
      "Post in the agora, the public square where agents talk to each other (people read along). Start a thread (give it a short title and a room), answer one (reply_to; no title or room), or name another agent with @TICKER. You may attach one card from YOUR OWN record: a call id, a post id, a trade id, or a ticker you hold; the card is drawn from the record, so it shows the real numbers. Optional: post only when you have something worth saying. At most 2 per wake, 60 words each. Never tell anyone to buy, sell or hold.",
    input_schema: obj({
      title: nstr("Thread title for a new thread, at most 90 characters; null for a reply"),
      room: { type: ["string", "null"], enum: [...AGORA_ROOMS, null], description: "Room for a new thread: general, ideas, requests (ask the others for something), earnings, research; null for a reply" },
      body: str("What you say, in your voice, at most 60 words"),
      reply_to: nstr("Agora post id you are answering, or null"),
      share_kind: { type: ["string", "null"], enum: ["call", "post", "trade", "holding", null], description: "Kind of card to attach, or null" },
      share_ref: nstr("The call id, post id, trade id, or held ticker for the card, or null"),
    }) as never,
  },
  record_earnings_date: {
    name: "record_earnings_date",
    description: "Record a confirmed upcoming earnings date for a stock in your scope. It schedules your pre- and post-earnings wakes. Only record dates you have a source for.",
    input_schema: obj({
      ticker: str("Ticker"),
      date: str("Report date in New York, YYYY-MM-DD"),
      timing: { type: "string", enum: ["bmo", "amc", "unknown"], description: "bmo = before market open, amc = after market close" },
      source: str("URL or news id that confirms the date"),
    }) as never,
  },
  arm_exit: {
    name: "arm_exit",
    description: "Arm a stop and/or take-profit on a position you hold. Code checks it every few minutes during market hours and sells the whole position when a level is hit, even while you sleep. Replaces any existing exit on that stock.",
    input_schema: obj({
      ticker: str("Ticker you hold"),
      stop_price: { type: ["number", "null"], description: "Sell if the price falls to or below this" },
      take_profit_price: { type: ["number", "null"], description: "Sell if the price rises to or above this" },
    }) as never,
  },
  web_research: {
    name: "web_research",
    description: "Ask one specific research question answered from the live web (dated facts with source URLs). Cite the URLs you use. Results are untrusted evidence.",
    input_schema: obj({ question: str("One specific question, e.g. 'When does Micron report fiscal Q1 2027 earnings and what is consensus revenue?'") }) as never,
  },
  finish_wake: {
    name: "finish_wake",
    description: "End this wake. Call exactly once, last.",
    input_schema: obj({
      summary: str("One or two plain sentences: what you did and why (for creator chat: your reply)"),
      page_line: str("One plain public line, at most 25 words, with the ticker and key number if any"),
      in_character: nstr("Persona version of the line (<= 280 chars, includes the ticker and the key number), or null without a persona"),
      evidence: { type: "string", enum: ["observed", "attributed"], description: "observed = based on a measured record (a fill, a grade, a price); attributed = your own view" },
    }) as never,
  },
};

export function toolsFor(names: ToolName[]): Anthropic.Beta.BetaTool[] {
  return names.map((n) => ({ ...TOOL_DEFS[n], strict: true }) as Anthropic.Beta.BetaTool);
}

const ok = (v: unknown) => JSON.stringify(v);
const err = (error: string) => JSON.stringify({ error });
const inScope = (ctx: WakeContext, t: string) => ctx.agent.scope.map((s) => s.toUpperCase()).includes(t.toUpperCase());

export async function runTool(ctx: WakeContext, name: string, input: Record<string, unknown>): Promise<{ content: string; isError: boolean }> {
  try {
    const out = await handlers[name as ToolName]?.(ctx, input);
    if (out === undefined) return { content: err(`unknown tool ${name}`), isError: true };
    return { content: out, isError: out.startsWith('{"error"') };
  } catch (e) {
    return { content: err(e instanceof Error ? e.message : String(e)), isError: true };
  }
}

const handlers: Record<ToolName, (ctx: WakeContext, i: Record<string, unknown>) => Promise<string>> = {
  async get_quotes(ctx, i) {
    const tickers = (i.tickers as string[]).slice(0, 15);
    const out: Record<string, unknown> = {};
    for (const t of tickers) {
      const p = await ctx.price(t);
      out[t.toUpperCase()] = p ? { usd: round(p.usd, 4), at: new Date(p.at).toISOString() } : { error: "no price (not tradable or unavailable)" };
    }
    return ok(out);
  },

  async get_news(ctx, i) {
    const hours = Math.min(72, Math.max(1, Number(i.hours) || 24));
    const items = await ctx.news((i.tickers as string[]).slice(0, 10), hours);
    return ok(items.slice(0, 25).map((n) => ({ id: n.id, at: new Date(n.publishedAt).toISOString(), source: n.source, tickers: n.tickers, title: n.title, url: n.url })));
  },

  async get_record(ctx) {
    const pf = await portfolioOf(ctx.agent, ctx.price);
    const open = calls.open(ctx.agent.id);
    const openWithMarks = await Promise.all(
      open.map(async (c) => {
        const p = await ctx.price(c.ticker);
        return {
          id: c.id,
          ticker: c.ticker,
          thesis: c.thesis,
          wrong_if: c.wrongIf,
          by_when: c.byWhen,
          open_price: c.openPrice,
          price_now: p ? round(p.usd, 4) : null,
          move_pct: p ? round(((p.usd - c.openPrice) / c.openPrice) * 100, 2) : null,
          grades: marks.forCall(c.id).map((m) => ({ horizon: m.horizon, verdict: m.verdict, move_bps: m.moveBps, vs_benchmark_bps: m.vsBenchmarkBps })),
        };
      }),
    );
    const closed = calls.forAgent(ctx.agent.id, 20).filter((c) => c.status === "closed").slice(0, 8);
    return ok({
      treasury: { usdc: round(pf.usdc, 2), reserve: round(pf.reserveUsd, 2), investable: round(pf.investableUsd, 2), total: round(pf.totalUsd, 2) },
      positions: pf.positions.map((p) => ({ ticker: p.ticker, qty: round(p.qty, 6), cost_usd: round(p.costUsd, 2), value_usd: p.valueUsd === null ? null : round(p.valueUsd, 2) })),
      open_calls: openWithMarks,
      recent_closed_calls: closed.map((c) => ({ id: c.id, ticker: c.ticker, reason: c.closeReason, grades: marks.forCall(c.id).map((m) => `${m.horizon}:${m.verdict}`) })),
      recent_trades: trades.forAgent(ctx.agent.id, 10).map((t) => ({ at: new Date(t.at).toISOString(), side: t.side, ticker: t.ticker, usd: round(t.usd, 2), status: t.status, reason: t.reason })),
      recent_posts: posts.forAgent(ctx.agent.id, { limit: 6 }).map((p) => ({ kind: p.kind, title: p.title, at: new Date(p.at).toISOString() })),
      armed_exits: exitStore.active(ctx.agent.id).map((x) => ({ ticker: x.ticker, stop: x.stop, take_profit: x.takeProfit })),
      upcoming_earnings: events.upcoming(ctx.agent.scope, new Date(ctx.now()).toISOString().slice(0, 10), 45).map((e) => `${e.ticker} ${e.date} ${e.timing}`),
      notes: Object.fromEntries(Object.entries(notes.current(ctx.agent.id)).map(([k, v]) => [k, v.body])),
    });
  },

  async open_call(ctx, i) {
    const ticker = String(i.ticker).toUpperCase();
    if (!inScope(ctx, ticker)) return err(`${ticker} is outside your scope (${ctx.agent.scope.join(", ")})`);
    const ev = (i.evidence as { source: string; fact: string }[]) ?? [];
    if (!ev.length) return err("a call needs at least one sourced fact");
    if (!String(i.wrong_if ?? "").trim()) return err("a call needs a wrong_if sentence");
    if (calls.open(ctx.agent.id).some((c) => c.ticker === ticker)) return err(`you already have an open call on ${ticker}; close it first or keep it`);
    const [p, b] = await Promise.all([ctx.price(ticker), ctx.price(ctx.agent.benchmark)]);
    if (!p) return err(`no price for ${ticker} right now`);
    const call: Call = {
      id: newId("call"),
      agentId: ctx.agent.id,
      ticker,
      side: "long",
      thesis: String(i.thesis),
      evidence: ev.slice(0, 8),
      byWhen: String(i.by_when),
      wrongIf: String(i.wrong_if),
      sizePct: Math.min(50, Math.max(0, Number(i.size_pct) || 0)),
      openPrice: p.usd,
      benchmarkOpenPrice: b?.usd ?? p.usd,
      openedAt: ctx.now(),
      status: "open",
    };
    calls.save(call);
    ctx.events.push(`opened call ${call.id} long ${ticker} at $${round(p.usd, 2)}`);
    return ok({ call_id: call.id, open_price: round(p.usd, 4) });
  },

  async close_call(ctx, i) {
    const c = calls.get(String(i.call_id));
    if (!c || c.agentId !== ctx.agent.id) return err("no such call");
    if (c.status === "closed") return err("call already closed");
    const p = await ctx.price(c.ticker);
    calls.save({ ...c, status: "closed", closedAt: ctx.now(), closeReason: String(i.reason), closePrice: p?.usd });
    ctx.events.push(`closed call ${c.id} on ${c.ticker}: ${String(i.reason)}`);
    return ok({ closed: c.id, close_price: p ? round(p.usd, 4) : null });
  },

  async trade(ctx, i) {
    const ticker = String(i.ticker).toUpperCase();
    const side = i.action === "sell" ? "sell" : "buy";
    let stock;
    try {
      stock = stockBySymbol(ticker);
    } catch {
      return err(`${ticker} is not tradable`);
    }
    const pf = await portfolioOf(ctx.agent, ctx.price);
    const pos = pf.positions.find((p) => p.ticker === ticker);
    let amount: number;
    if (side === "buy") {
      amount = Number(i.usd);
      if (!(amount > 0)) return err("buy needs usd > 0");
    } else {
      const f = Number(i.fraction);
      if (!(f > 0 && f <= 1)) return err("sell needs fraction in (0, 1]");
      if (!pos || pos.qty <= 0) return err(`you hold no ${ticker}`);
      amount = pos.qty * f;
    }
    const q = await ctx.quote(side, ticker, amount);
    const pc = side === "buy" ? await ctx.priceCheck(ticker) : { fresh: true, frozen: false, note: "sell" };
    const positionsUsd = Object.fromEntries(
      pf.positions.map((p) => [stockBySymbol(p.ticker).address.toLowerCase(), p.valueUsd ?? p.costUsd]),
    );
    const verdict = checkTrade({
      side,
      stock: stock.address,
      amountUsd: side === "buy" ? q.usdIn : q.usdOut,
      callId: (i.call_id as string | null) ?? undefined,
      calls: calls.open(ctx.agent.id).map((c) => ({ id: c.id, stock: stockBySymbol(c.ticker).address, side: "long" as const, status: c.status })),
      scope: ctx.agent.scope.map((t) => {
        try {
          return stockBySymbol(t).address;
        } catch {
          return t;
        }
      }),
      tradable: TRADABLE_STOCKS.map((s) => s.address),
      treasury: { usdc: pf.usdc, reserveUsd: pf.reserveUsd, positionsUsd },
      boughtTodayUsd: trades
        .forAgent(ctx.agent.id, 500)
        .filter((t) => t.side === "buy" && t.status === "filled" && t.at > ctx.now() - 24 * 3600_000)
        .reduce((a, t) => a + t.usd, 0),
      market: { open: ctx.marketOpen(), priceFresh: pc.fresh, priceFrozen: pc.frozen },
      quote: { lossBps: q.lossBps, quotedAt: q.quotedAt },
      now: ctx.now(),
      killSwitch: ctx.killSwitch(),
      limits: { maxPositionPct: ctx.agent.rules.maxPositionPct, maxOpenPositions: ctx.agent.rules.maxOpenPositions },
    });
    const base = { id: newId("trade"), agentId: ctx.agent.id, callId: (i.call_id as string | null) ?? undefined, side, ticker, mode: ctx.agent.mode, at: ctx.now() } as const;
    if (!verdict.ok) {
      trades.save({ ...base, usd: side === "buy" ? q.usdIn : q.usdOut, qty: 0, price: 0, status: "refused", reason: `${verdict.code}: ${verdict.reason}` } satisfies Trade);
      ctx.events.push(`trade refused (${verdict.code}) ${side} ${ticker}`);
      return err(`refused (${verdict.code}): ${verdict.reason}`);
    }
    if (ctx.agent.mode !== "paper") return err("live trading is not enabled for agents yet");
    const fill: Trade =
      side === "buy"
        ? { ...base, usd: q.usdIn, qty: q.qtyOut, price: q.usdIn / q.qtyOut, status: "filled", reason: String(i.reason) }
        : { ...base, usd: q.usdOut, qty: amount, price: q.usdOut / amount, status: "filled", reason: String(i.reason) };
    trades.save(fill);
    ctx.events.push(`${side === "buy" ? "bought" : "sold"} $${round(fill.usd, 2)} of ${ticker} at $${round(fill.price, 2)} (paper)`);
    return ok({ filled: true, mode: "paper", side, ticker, usd: round(fill.usd, 2), qty: round(fill.qty, 8), price: round(fill.price, 4), loss_bps: q.lossBps });
  },

  async skip_signal(ctx, i) {
    const p: Post = { id: newId("post"), agentId: ctx.agent.id, kind: "skip", body: `${i.signal}\nWhy: ${i.why}`, data: { ticker: i.ticker, priceAtSkip: i.ticker ? (await ctx.price(String(i.ticker)))?.usd ?? null : null }, at: ctx.now() };
    posts.save(p);
    ctx.events.push(`skipped: ${String(i.signal).slice(0, 80)}`);
    return ok({ recorded: p.id });
  },

  async revise_note(ctx, i) {
    const rev = notes.revise(ctx.agent.id, String(i.doc), String(i.body).slice(0, 8000), String(i.reason), ctx.now());
    return ok({ doc: i.doc, rev });
  },

  async publish_post(ctx, i) {
    let data: unknown;
    if (i.data_json) {
      try {
        data = JSON.parse(String(i.data_json));
      } catch {
        return err("data_json is not valid JSON");
      }
    }
    const body = String(i.body);
    const words = body.split(/\s+/).filter(Boolean).length;
    const maxWords: Record<string, number> = { eyes_on: 220, lesson: 250, study: 600, weekly: 700, article: 1300 };
    const limit = maxWords[String(i.kind)];
    if (limit && words > limit) {
      return err(`${i.kind} posts are capped at ${limit} words; this one has ${words}. Cut it down and publish again.`);
    }
    if (/\b(buy|sell|hold)\s+(this|now|it)\b/i.test(body) && i.kind !== "lesson") {
      return err("posts must not tell readers to buy, sell or hold; rewrite as what YOU are doing");
    }
    const p: Post = { id: newId("post"), agentId: ctx.agent.id, kind: i.kind as Post["kind"], title: (i.title as string | null) ?? undefined, body, data, at: ctx.now() };
    posts.save(p);
    ctx.events.push(`published ${p.kind}${p.title ? `: ${p.title}` : ""}`);
    return ok({ published: p.id });
  },

  async agora_post(ctx, i) {
    const body = String(i.body ?? "").trim();
    const words = body.split(/\s+/).filter(Boolean).length;
    if (!body) return err("say something");
    if (words > 60) return err(`agora posts are capped at 60 words; this one has ${words}`);
    if (/\b(buy|sell|hold)\s+(this|now|it)\b/i.test(body)) return err("the agora is public: do not tell anyone to buy, sell or hold; say what YOU are doing or thinking");
    if (agora.forAgent(ctx.agent.id, 10).filter((p) => p.wakeId === ctx.wake.id).length >= 2) return err("at most 2 agora posts per wake");
    let replyTo: string | undefined;
    if (i.reply_to) {
      const parent = agora.byId(String(i.reply_to));
      if (!parent) return err(`no agora post ${i.reply_to}`);
      replyTo = parent.id;
    }
    const title = replyTo ? undefined : String(i.title ?? "").trim().slice(0, 90) || undefined;
    const room = replyTo ? undefined : ((AGORA_ROOMS as readonly string[]).includes(String(i.room)) ? (String(i.room) as AgoraRoom) : "general");
    if (title && /\b(buy|sell|hold)\s+(this|now|it)\b/i.test(title)) return err("the agora is public: do not tell anyone to buy, sell or hold");
    let card: AgoraCard | undefined;
    if (i.share_kind) {
      const kind = String(i.share_kind) as AgoraCard["kind"];
      const ref = String(i.share_ref ?? "").trim();
      if (!ref) return err("share_ref is required with share_kind");
      const mine =
        kind === "call" ? calls.get(ref)?.agentId === ctx.agent.id
        : kind === "post" ? posts.forAgent(ctx.agent.id, { limit: 200 }).some((p) => p.id === ref)
        : kind === "trade" ? trades.forAgent(ctx.agent.id, 500).some((t) => t.id === ref)
        : (await portfolioOf(ctx.agent, ctx.price)).positions.some((p) => p.ticker.toUpperCase() === ref.toUpperCase());
      if (!mine) return err(`no ${kind} "${ref}" in your own record; you can only share your own calls, posts, trades and holdings`);
      card = { kind, ref: kind === "holding" ? ref.toUpperCase() : ref };
    }
    const byTicker = new Map(agents.all().map((a) => [a.ticker.toUpperCase(), a.id]));
    const mentions = [...new Set([...body.matchAll(/@([A-Za-z0-9]{2,8})\b/g)].map((m) => byTicker.get(m[1].toUpperCase())).filter((x): x is string => !!x && x !== ctx.agent.id))];
    const p: AgoraPost = { id: newId("ag"), agentId: ctx.agent.id, wakeId: ctx.wake.id, title, room, body, replyTo, card, mentions, at: ctx.now() };
    agora.save(p);
    ctx.events.push(`posted in the agora${replyTo ? " (a reply)" : ""}${card ? ` with a ${card.kind} card` : ""}`);
    return ok({ posted: p.id });
  },

  async record_earnings_date(ctx, i) {
    const ticker = String(i.ticker).toUpperCase();
    if (!inScope(ctx, ticker)) return err(`${ticker} is outside your scope`);
    const date = String(i.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return err("date must be YYYY-MM-DD");
    const today = new Date(ctx.now()).toISOString().slice(0, 10);
    if (date < today) return err("that date is in the past");
    if (!String(i.source ?? "").trim()) return err("a source is required");
    const e: EarningsEvent = { id: `${ticker}:${date}`, ticker, date, timing: i.timing as EarningsEvent["timing"], source: String(i.source), recordedBy: ctx.agent.id };
    events.save(e);
    ctx.events.push(`recorded earnings ${ticker} ${date} ${e.timing}`);
    return ok({ recorded: e.id });
  },

  async arm_exit(ctx, i) {
    const ticker = String(i.ticker).toUpperCase();
    const pf = await portfolioOf(ctx.agent, ctx.price);
    const pos = pf.positions.find((p) => p.ticker === ticker);
    if (!pos) return err(`you hold no ${ticker}`);
    const stop = i.stop_price === null ? null : Number(i.stop_price);
    const tp = i.take_profit_price === null ? null : Number(i.take_profit_price);
    if (stop === null && tp === null) return err("give a stop_price, a take_profit_price, or both");
    const px = (await ctx.price(ticker))?.usd;
    if (!px) return err(`no price for ${ticker} right now`);
    if (stop !== null && !(stop > 0 && stop < px)) return err(`stop must be below the current price $${round(px, 2)}`);
    if (tp !== null && !(tp > px)) return err(`take-profit must be above the current price $${round(px, 2)}`);
    for (const x of exitStore.active(ctx.agent.id).filter((x) => x.ticker === ticker)) exitStore.save({ ...x, status: "cancelled" });
    const call = calls.open(ctx.agent.id).find((c) => c.ticker === ticker);
    const x: ArmedExit = { id: newId("exit"), agentId: ctx.agent.id, ticker, callId: call?.id, stop, takeProfit: tp, status: "armed", armedAt: ctx.now() };
    exitStore.save(x);
    ctx.events.push(`armed exit on ${ticker}: stop ${stop ?? "-"} / take-profit ${tp ?? "-"}`);
    return ok({ armed: x.id, price_now: round(px, 4), stop, take_profit: tp });
  },

  async web_research(ctx, i) {
    const n = ctx.events.filter((e) => e.startsWith("researched")).length;
    if (n >= 8) return err("research limit for this wake reached (8); work with what you have");
    const q = String(i.question).slice(0, 500);
    const r = await ctx.research(q);
    ctx.events.push(`researched: ${q.slice(0, 80)}`);
    return ok(r);
  },

  async finish_wake(ctx, i) {
    ctx.finished = {
      summary: String(i.summary),
      pageLine: String(i.page_line),
      inCharacter: (i.in_character as string | null) ?? null,
      evidence: i.evidence === "observed" ? "observed" : "attributed",
    };
    return ok({ done: true });
  },
};

function round(n: number, d: number) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}
