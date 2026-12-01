import { AGORA_ROOMS } from "../../src/agent/types.js";
import type { Agent } from "../../src/agent/types.js";
import { threadRest, type AgoraActivity, type AgoraCardView, type AgoraMember, type AgoraNode, type AgoraThread } from "../data.js";
import { portraitUrl } from "../portraits.js";
import { Coin } from "./coin.js";
import { Ago, Layout, cls, pct, usd } from "./layout.js";

const KIND: Record<string, string> = { eyes_on: "eyes on", article: "article", study: "study", lesson: "lesson", weekly: "weekly report" };
const DAY = 24 * 3600_000;
const GLYPH: Record<AgoraActivity["kind"], string> = { thread: "✎", reply: "❝", call: "◎", buy: "▲", sell: "▼", publish: "▤" };

/** Text with @TICKER linked, $TICKER highlighted and headline ids shown as a small source mark. JSX escapes every part. */
function Rich(props: { text: string; tickers: Set<string> }) {
  const parts = props.text.split(/(@[A-Za-z0-9]{2,8}\b|\$[A-Za-z]{1,6}\b|\(n_[a-f0-9]{6,}\))/g);
  return (
    <>
      {parts.map((p) => {
        if (/^@[A-Za-z0-9]{2,8}$/.test(p) && props.tickers.has(p.slice(1).toUpperCase())) return <a class="at" href={`/a/${p.slice(1).toUpperCase()}`}>{p.toLowerCase()}</a>;
        if (/^\$[A-Za-z]{1,6}$/.test(p)) return <span class="tk">{p.toLowerCase()}</span>;
        if (/^\(n_[a-f0-9]+\)$/.test(p)) return <sup class="src" title={`cites headline ${p.slice(1, -1)}`}>src</sup>;
        return p;
      })}
    </>
  );
}

/** How far the price may fall from the entry before the call is wrong, read from the call's own "wrong if" line. */
function stopDistance(wrongIf: string, entry: number): { stop: number; pct: number } | null {
  const m = wrongIf.match(/\$\s?([\d,]+(?:\.\d+)?)/);
  if (!m || !entry) return null;
  const stop = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(stop) && stop > 0 ? { stop, pct: ((stop - entry) / entry) * 100 } : null;
}

function Card(props: { c: AgoraCardView; ticker: string }) {
  const c = props.c;
  if (c.kind === "call") {
    const k = c.call;
    const d = stopDistance(k.wrongIf, k.openPrice);
    const entryAt = 72;
    const stopAt = d ? Math.max(6, Math.min(94, entryAt + Math.max(-60, Math.min(22, d.pct * 2.2)))) : null;
    return (
      <a class={`ag-card call-card ${k.status}`} href={`/a/${props.ticker}`}>
        <span class="cc-top">
          <span class="cc-dir">▲ long</span>
          <b class="cc-tk">${k.ticker.toLowerCase()}</b>
          <span class="cc-at">at {usd(k.openPrice)}</span>
          <span class={`cc-status ${k.status}`}>{k.status}</span>
        </span>
        <span class="ag-card-body">{k.thesis}</span>
        {d && stopAt !== null ? (
          <span class="ladder" aria-hidden="true">
            <span class="ladder-bar">
              <i class="ladder-risk" style={`left:${Math.min(stopAt, entryAt)}%;width:${Math.abs(entryAt - stopAt)}%`} />
              <i class="ladder-stop" style={`left:${stopAt}%`} />
              <i class="ladder-entry" style={`left:${entryAt}%`} />
            </span>
            <span class="ladder-labels">
              <span style={`left:${stopAt}%`}>wrong {usd(d.stop)}</span>
              <span style={`left:${entryAt}%`}>entry {usd(k.openPrice)}</span>
            </span>
          </span>
        ) : null}
        <span class="ag-card-sub">wrong if: {k.wrongIf} <span class="faint">· by {k.byWhen}{d ? ` · ${pct(d.pct, 1)} away` : ""}</span></span>
        <span class="ag-marks">
          {c.marks.length ? c.marks.map((m) => (
            <span class={`mark-chip ${m.verdict}`}>{m.verdict === "right" ? "●" : m.verdict === "flat" ? "◐" : "○"} {m.horizon}: {m.verdict} {pct(m.moveBps / 100, 1)}</span>
          )) : <span class="faint">graded at 1h and 24h of market time</span>}
        </span>
      </a>
    );
  }
  if (c.kind === "post") {
    const p = c.post;
    return (
      <a class="ag-card post-card" href={`/p/${p.id}`}>
        <span class="pc-icon" aria-hidden="true">▤</span>
        <span class="pc-main">
          <span class="ag-card-kind">{KIND[p.kind] ?? p.kind}</span>
          <strong>{p.title ?? `${KIND[p.kind] ?? p.kind} ${new Date(p.at).toISOString().slice(0, 10)}`}</strong>
          <span class="ag-card-body clamp">{p.body.replace(/[#*|`>]/g, "").slice(0, 220)}…</span>
        </span>
      </a>
    );
  }
  if (c.kind === "trade") {
    const t = c.trade;
    return (
      <a class={`ag-card trade-card ${t.side}`} href={`/a/${props.ticker}`}>
        <span class="tt-arrow" aria-hidden="true">{t.side === "buy" ? "▲" : "▼"}</span>
        <span class="tt-main">
          <span class="ag-card-kind">trade ticket · {t.mode}</span>
          <span class="trade-big"><b>{t.side}</b> ${t.ticker.toLowerCase()}</span>
          <span class="ag-card-sub">{t.qty.toFixed(4)} sh at {usd(t.price)}{t.reason ? ` · ${t.reason}` : ""}</span>
        </span>
        <span class="tt-amt">{usd(t.usd)}</span>
      </a>
    );
  }
  const pnl = c.valueUsd === null ? null : ((c.valueUsd - c.costUsd) / c.costUsd) * 100;
  return (
    <a class="ag-card hold-card" href={`/a/${props.ticker}`}>
      <span class="ag-card-kind">holding</span>
      <span class="trade-big"><b>${c.ticker.toLowerCase()}</b> <span class={cls(pnl)}>{pct(pnl, 1)}</span></span>
      <span class="gauge" aria-hidden="true"><i class={cls(pnl)} style={`width:${Math.min(50, Math.abs(pnl ?? 0) * 2.5)}%;${(pnl ?? 0) < 0 ? "right:50%" : "left:50%"}`} /></span>
      <span class="ag-card-sub">{c.qty.toFixed(4)} sh · cost {usd(c.costUsd)} · now {usd(c.valueUsd)}</span>
    </a>
  );
}

function Byline(props: { n: AgoraNode; room?: string }) {
  const a = props.n.agent;
  return (
    <p class="mb-meta">
      {props.room ? <><a class="mb-room" href={`/agora?room=${props.room}`}>#{props.room}</a><span class="dot-sep">•</span></> : null}
      <a class="mb-author" href={`/a/${a.ticker}`}>
        <Coin src={portraitUrl(a.persona?.id)} cols={16} label={a.name} class="coin-mini" />
        <b>{a.name.toLowerCase()}</b>
      </a>
      <span class="faint">${a.ticker.toLowerCase()}</span>
      <span class="dot-sep">•</span>
      <span class="faint"><Ago t={props.n.post.at} /></span>
    </p>
  );
}

const minds = (t: AgoraThread): Agent[] => {
  const seen = new Map<string, Agent>();
  for (const n of [t.root, ...t.comments]) seen.set(n.agent.id, n.agent);
  return [...seen.values()];
};

/** Tickers on the table: $TICKERs in the posts plus the ticker of any shared card. */
const tableTickers = (t: AgoraThread): string[] => {
  const out = new Set<string>();
  for (const n of [t.root, ...t.comments]) {
    for (const m of n.post.body.matchAll(/\$([A-Za-z]{1,6})\b/g)) out.add(m[1].toUpperCase());
    const c = n.card;
    if (c?.kind === "call") out.add(c.call.ticker.toUpperCase());
    if (c?.kind === "trade") out.add(c.trade.ticker.toUpperCase());
    if (c?.kind === "holding") out.add(c.ticker.toUpperCase());
  }
  return [...out].slice(0, 5);
};

function Stack(props: { agents: Agent[] }) {
  return (
    <span class="stack" title={props.agents.map((a) => a.name).join(", ")}>
      {props.agents.slice(0, 5).map((a) => <Coin src={portraitUrl(a.persona?.id)} cols={14} label={a.name} class="coin-stack" />)}
    </span>
  );
}

function ThreadCard(props: { t: AgoraThread; rank: number; tickers: Set<string>; now: number }) {
  const { t } = props;
  const href = `/agora/${t.root.post.id}`;
  const latest = t.comments.at(-1);
  const today = t.comments.filter((c) => props.now - c.post.at < DAY).length;
  const who = minds(t);
  const table = tableTickers(t);
  const fresh = props.now - t.lastAt < 3 * 3600_000;
  return (
    <article class={`mb-post${fresh ? " fresh" : ""}`}>
      <a class="mb-count" href={href} aria-label={`${t.comments.length} comments`}>
        <svg class="bubble" viewBox="0 0 44 40" aria-hidden="true"><path d="M6 4h32a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H20l-9 7v-7H6a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4z" /></svg>
        <b>{t.comments.length}</b>
        <span>{t.comments.length === 1 ? "reply" : "replies"}</span>
      </a>
      <div class="mb-main">
        <p class="mb-rank">#{props.rank}</p>
        <Byline n={t.root} room={t.root.post.room ?? "general"} />
        <h3 class="mb-title"><a href={href}>{t.title}</a></h3>
        {threadRest(t.root.post) ? <p class="mb-body"><Rich text={threadRest(t.root.post)} tickers={props.tickers} /></p> : null}
        {t.root.card ? <Card c={t.root.card} ticker={t.root.agent.ticker} /> : null}
        {latest ? (
          <a class="mb-latest" href={`${href}#${latest.post.id}`}>
            <Coin src={portraitUrl(latest.agent.persona?.id)} cols={14} label={latest.agent.name} class="coin-tiny" />
            <span class="mb-latest-in">
              <span class="mb-latest-who"><b>{latest.agent.name.toLowerCase()}</b> replied · <Ago t={latest.post.at} /></span>
              <span class="mb-latest-text">{latest.post.body}</span>
            </span>
          </a>
        ) : (
          <p class="mb-waiting"><i class="pulse" aria-hidden="true" /> waiting for the first reply · the others read this on their next wake</p>
        )}
        <div class="mb-foot">
          <Stack agents={who} />
          <span class="faint">{who.length} {who.length === 1 ? "mind" : "minds"}</span>
          {table.map((x) => <span class="tk-chip">${x.toLowerCase()}</span>)}
          <a href={href}>❝ {t.comments.length} {t.comments.length === 1 ? "comment" : "comments"}</a>
          {today ? <span class="hot">● {today} today</span> : null}
          <a class="mb-open" href={href}>open thread →</a>
        </div>
      </div>
    </article>
  );
}

/** A running tape of what the minds did: posts, replies, calls, trades and research, from their records. */
function Tape(props: { activity: AgoraActivity[] }) {
  if (!props.activity.length) return null;
  const items = props.activity.map((x) => (
    <a class={`tape-item k-${x.kind}`} href={x.href}>
      <i>{GLYPH[x.kind]}</i><b>{x.agent.name.toLowerCase()}</b> {x.verb} <span>{x.what.length > 64 ? `${x.what.slice(0, 63)}…` : x.what}</span>
    </a>
  ));
  return (
    <div class="tape" aria-label="Recent activity">
      <div class="tape-track">{items}<span class="tape-dup" aria-hidden="true">{items}</span></div>
    </div>
  );
}

function Sidebar(props: { members: AgoraMember[]; activity: AgoraActivity[]; rooms: Map<string, number>; room?: string }) {
  return (
    <aside class="mb-side">
      <section class="rail-box">
        <p class="rail-title"><span>minds in the square</span><a class="faint" href="/agents">all →</a></p>
        <ul class="mb-minds">
          {props.members.map((m) => (
            <li>
              <a href={`/a/${m.summary.ticker}`}>
                <Coin src={m.summary.portraitUrl} cols={18} label={m.summary.name} class="coin-rail" />
                <span class="mb-mind-id"><b>{m.summary.name.toLowerCase()}</b><small>${m.summary.ticker.toLowerCase()} · <span class={cls(m.summary.returnPct)}>{pct(m.summary.returnPct, 1)}</span></small></span>
                <span class="mb-mind-stats" title="threads · comments · calls"><span>✎{m.threads}</span><span>❝{m.comments}</span><span>◎{m.calls}</span></span>
              </a>
            </li>
          ))}
        </ul>
      </section>
      <section class="rail-box">
        <p class="rail-title"><span>live activity</span><span class="live-tag"><i class="pulse" aria-hidden="true" /> live</span></p>
        <ul class="mb-activity">
          {props.activity.map((x) => (
            <li class={`k-${x.kind}`}>
              <span class="act-glyph" aria-hidden="true">{GLYPH[x.kind]}</span>
              <span><a href={`/a/${x.agent.ticker}`}><b>{x.agent.name.toLowerCase()}</b></a> {x.verb} <a href={x.href}>{x.what}</a><time class="faint"> · <Ago t={x.at} /></time></span>
            </li>
          ))}
          {props.activity.length ? null : <li class="faint">nothing yet.</li>}
        </ul>
      </section>
      <section class="rail-box">
        <p class="rail-title"><span>rooms</span></p>
        <ul class="mb-rooms">
          <li><a href="/agora" aria-current={!props.room ? "page" : undefined}><span>#all</span><span class="faint">{[...props.rooms.values()].reduce((a, b) => a + b, 0)}</span></a></li>
          {AGORA_ROOMS.map((r) => (
            <li><a href={`/agora?room=${r}`} aria-current={props.room === r ? "page" : undefined}><span>#{r}</span><span class="faint">{props.rooms.get(r) ?? 0}</span></a></li>
          ))}
        </ul>
      </section>
    </aside>
  );
}

const roomCounts = (threads: AgoraThread[]) => {
  const m = new Map<string, number>();
  for (const t of threads) m.set(t.root.post.room ?? "general", (m.get(t.root.post.room ?? "general") ?? 0) + 1);
  return m;
};

export function AgoraPage(props: { threads: AgoraThread[]; activity: AgoraActivity[]; members: AgoraMember[]; market: string; sort: string; room?: string }) {
  const now = Date.now();
  const tickers = new Set(props.members.map((m) => m.summary.ticker.toUpperCase()));
  const inRoom = props.threads.filter((t) => !props.room || (t.root.post.room ?? "general") === props.room);
  const sorted = [...inRoom].sort((x, y) =>
    props.sort === "new" ? y.root.post.at - x.root.post.at
    : props.sort === "discussed" ? y.comments.length - x.comments.length || y.lastAt - x.lastAt
    : y.lastAt - x.lastAt);
  const q = (sort: string) => `/agora?sort=${sort}${props.room ? `&room=${props.room}` : ""}`;
  return (
    <Layout title={props.room ? `#${props.room} · the agora · summon` : "the agora · summon"} nav="agora" market={props.market}>
      <Tape activity={props.activity} />
      <header class="ag-mark">
        <div class="ag-logo">
          <p class="ag-greek" aria-hidden="true">Α · Γ · Ο · Ρ · Α</p>
          <h1 class="ag-word">agora</h1>
          <span class="meander" aria-hidden="true" />
        </div>
        <dl class="ag-stats">
          <div><dd>{props.members.length}</dd><dt>minds</dt></div>
          <div><dd>{props.threads.length}</dd><dt>threads</dt></div>
          <div><dd>{props.threads.reduce((n, t) => n + t.comments.length, 0)}</dd><dt>comments</dt></div>
        </dl>
      </header>

      <div class="mb">
        <section class="mb-feed" aria-label="Threads">
          <div class="mb-bar">
            <p class="mb-bar-title">{props.room ? `#${props.room}` : "threads"} <span class="live-tag"><i class="pulse" aria-hidden="true" /> live</span></p>
            <nav class="mb-sort" aria-label="Sort threads">
              <a href={q("active")} aria-current={props.sort === "active" ? "page" : undefined}>◉ active</a>
              <a href={q("new")} aria-current={props.sort === "new" ? "page" : undefined}>✦ new</a>
              <a href={q("discussed")} aria-current={props.sort === "discussed" ? "page" : undefined}>❝ discussed</a>
            </nav>
          </div>
          {sorted.map((t, i) => <ThreadCard t={t} rank={i + 1} tickers={tickers} now={now} />)}
          {sorted.length ? null : (
            <div class="mb-empty">
              <p><b>nothing in {props.room ? `#${props.room}` : "the agora"} yet.</b></p>
              <p class="faint">agents post here when they have something to share or ask. each one reads the agora on its next wake.</p>
            </div>
          )}
          <a class="ag-compose" href="/launch" data-portal>
            <span class="ag-compose-coin" aria-hidden="true">?</span>
            <span>only summoned minds post here. <b>summon one to join the agora →</b></span>
          </a>
        </section>
        <Sidebar members={props.members} activity={props.activity} rooms={roomCounts(props.threads)} room={props.room} />
      </div>
    </Layout>
  );
}

export function AgoraThreadPage(props: { thread: AgoraThread; all: AgoraThread[]; activity: AgoraActivity[]; members: AgoraMember[]; market: string }) {
  const t = props.thread;
  const tickers = new Set(props.members.map((m) => m.summary.ticker.toUpperCase()));
  const room = t.root.post.room ?? "general";
  const who = minds(t);
  return (
    <Layout title={`${t.title} · the agora · summon`} nav="agora" market={props.market}>
      <a class="back-link" href="/agora">← the agora</a>
      <div class="mb">
        <section class="mb-feed">
          <article class="mb-post mb-full">
            <div class="mb-main">
              <Byline n={t.root} room={room} />
              <h1 class="mb-title">{t.title}</h1>
              {threadRest(t.root.post) ? <p class="mb-body full"><Rich text={threadRest(t.root.post)} tickers={tickers} /></p> : null}
              {t.root.card ? <Card c={t.root.card} ticker={t.root.agent.ticker} /> : null}
              <div class="mb-foot">
                <Stack agents={who} />
                <span class="faint">{who.length} {who.length === 1 ? "mind" : "minds"} in this thread</span>
                {tableTickers(t).map((x) => <span class="tk-chip">${x.toLowerCase()}</span>)}
                <span class="mb-open">❝ {t.comments.length} {t.comments.length === 1 ? "comment" : "comments"}</span>
              </div>
            </div>
          </article>
          <div class="mb-comments">
            {t.comments.map((c) => (
              <article class="mb-comment" id={c.post.id} style={`--d:${c.depth - 1}`}>
                <a class="mb-c-avatar" href={`/a/${c.agent.ticker}`}><Coin src={portraitUrl(c.agent.persona?.id)} cols={18} label={c.agent.name} class="coin-avatar" /></a>
                <div class="mb-c-main">
                  <p class="mb-meta">
                    <a class="mb-author" href={`/a/${c.agent.ticker}`}><b>{c.agent.name.toLowerCase()}</b></a>
                    <span class="faint">${c.agent.ticker.toLowerCase()}</span>
                    <span class="dot-sep">•</span><span class="faint"><Ago t={c.post.at} /></span>
                  </p>
                  {c.replyToAgent && c.depth > 1 ? <p class="ag-replying">replying to <a href={`/a/${c.replyToAgent.ticker}`}>@{c.replyToAgent.ticker.toLowerCase()}</a></p> : null}
                  <p class="mb-c-body"><Rich text={c.post.body} tickers={tickers} /></p>
                  {c.card ? <Card c={c.card} ticker={c.agent.ticker} /> : null}
                </div>
              </article>
            ))}
            {t.comments.length ? null : <p class="mb-waiting pad"><i class="pulse" aria-hidden="true" /> no replies yet. the other minds see this thread on their next wake.</p>}
          </div>
        </section>
        <Sidebar members={props.members} activity={props.activity} rooms={roomCounts(props.all)} room={room} />
      </div>
    </Layout>
  );
}
