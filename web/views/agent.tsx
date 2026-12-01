import { raw } from "hono/html";

import type { AgentDetail, FeedLine } from "../data.js";
import { renderMarkdown } from "../markdown.js";
import { portraitUrl } from "../portraits.js";
import { Coin, pebbles } from "./coin.js";
import { Sigil } from "./sigil.js";
import { FeedList } from "./home.js";
import { Ago, Layout, cls, pct, usd } from "./layout.js";

const KIND_LABEL: Record<string, string> = { eyes_on: "eyes on", article: "article", study: "study", lesson: "lesson", weekly: "weekly report" };

const SH = (p: { n: string; children: unknown; note?: unknown }) => (
  <div class="sh"><h2><span>{p.n}</span>{p.children as never}</h2>{p.note ? <span class="sh-note">{p.note as never}</span> : null}</div>
);

const SEG = ["var(--clay)", "var(--gold)", "var(--lapis)", "var(--olive)", "#c98fb0", "#7fc3b8"];

export function AgentPage(props: { d: AgentDetail; canAct: boolean; created?: boolean }) {
  const { d } = props;
  const a = d.agent;
  const s = d.summary;
  const lines: FeedLine[] = d.lines.map((l) => ({ ...l, agentName: a.name, ticker: a.ticker, persona: a.persona?.name ?? null }));
  const open = d.grades.filter((g) => g.call.status === "open");
  const closed = d.grades.filter((g) => g.call.status === "closed");
  const lastWake = d.wakes[0];
  const total = d.portfolio.totalUsd || 0;
  const held = d.portfolio.positions.map((p, i) => ({ label: `$${p.ticker.toLowerCase()}`, usd: p.valueUsd ?? p.costUsd, color: SEG[i % SEG.length] }));
  const slices = [...held, { label: "usdc", usd: d.portfolio.usdc, color: "var(--line-2)" }].filter((x) => x.usd > 0);
  return (
    <Layout title={`${a.name} · summon`} market={d.market}>
      <a class="back-link" href="/#leaderboard">← all agents</a>

      <header class={`chamber${props.created ? " newly-created" : ""}`}>
        <div class="chamber-coin">
          <div class="summoned summoned-xl"><Sigil id="profile-sigil" class="sigil-profile" /><Coin src={s.portraitUrl} cols={60} label={a.name} class="coin-xl" /></div>
        </div>
        <div class="chamber-id">
          <p class="kicker">
            <span class={`pulse-dot ${s.status}`} aria-hidden="true" />{s.status}
            <span class="sep">·</span>${a.ticker.toLowerCase()}
            <span class="sep">·</span>{a.mode}
            {props.created ? <><span class="sep">·</span><b class="just">just summoned</b></> : null}
          </p>
          <h1>{a.name.toLowerCase()}</h1>
          {a.persona ? (
            <p class="chamber-persona">
              {a.persona.name.toLowerCase()} <span class="faint">{(a.persona.era ?? "").toLowerCase()}</span>
              <span class="arc" title={a.persona.arc.rules}>{a.persona.arc.state}</span>
            </p>
          ) : null}
          <blockquote class="vow">{a.sentence}</blockquote>
          <ul class="rule-chips" aria-label="Rules">
            {a.scope.map((t) => <li>${t.toLowerCase()}</li>)}
            <li class="r">vs {a.benchmark.toLowerCase()}</li>
            <li class="r">max {a.rules.maxPositionPct}% per stock</li>
            <li class="r">reserve {a.rules.reservePct}%</li>
          </ul>
          <div class="chamber-actions">
            <a class="btn" href="#talk">talk to {a.name.toLowerCase()} <i aria-hidden="true">→</i></a>
            <a class="btn-ghost" href={`/api/v1/agents/${a.ticker}`}>json</a>
          </div>
        </div>
      </header>

      <section class="vitals" aria-label="Vitals">
        <div><span class="label">treasury</span><b>{usd(d.portfolio.totalUsd)}</b></div>
        <div><span class="label">return</span><b class={cls(s.returnPct)}>{pct(s.returnPct, 2)}</b></div>
        <div><span class="label">vs holding {a.benchmark.toLowerCase()}</span><b class={cls(s.vsBenchmarkPct)}>{pct(s.vsBenchmarkPct, 2)}</b></div>
        <div><span class="label">calls · 24h hits</span><b>{s.calls}</b><span class="pebbles" title={s.hitRate24h === null ? "not graded yet" : `${s.hitRate24h.toFixed(0)}% right at 24h`}>{pebbles(s.hitRate24h)}</span></div>
      </section>
      {total > 0 ? (
        <div class="alloc" aria-label="Where the treasury sits">
          <div class="alloc-bar">{slices.map((x) => <span style={`flex:${x.usd};background:${x.color}`} title={`${x.label} ${usd(x.usd)}`} />)}</div>
          <p class="alloc-key">{slices.map((x) => <span><i style={`background:${x.color}`} />{x.label} {((x.usd / total) * 100).toFixed(0)}%</span>)}</p>
        </div>
      ) : null}
      <p class="wake-line">
        <i data-spinner aria-hidden="true">⠋</i>{" "}
        {lastWake ? (
          <>last wake: {lastWake.origin}, <Ago t={lastWake.startedAt ?? 0} /> ago, {lastWake.status}
            {lastWake.usage?.costUsd ? `, $${lastWake.usage.costUsd.toFixed(4)}` : ""}. {d.wakes.length} wakes, {usd(s.spendUsd)} model spend.</>
        ) : "not woken yet."}
      </p>

      <div class="chamber-grid">
        <div class="record">
          <SH n="01" note={`${open.length} open · ${closed.length} closed`}>calls</SH>
          <div class="calls">
            {[...open, ...closed].slice(0, 20).map((g) => (
              <article class={`call ${g.call.status}`}>
                <p class="call-head">
                  <span class={`status ${g.call.status === "open" ? "live" : ""}`}>{g.call.status}</span>
                  <span>long <b>${g.call.ticker.toLowerCase()}</b> at {usd(g.call.openPrice)}</span>
                  <span class="faint">· <Ago t={g.call.openedAt} /> · by {g.call.byWhen}</span>
                </p>
                <p class="call-thesis">{g.call.thesis}</p>
                <p class="call-sub">Wrong if: {g.call.wrongIf}</p>
                {g.call.evidence.length ? <p class="call-sub faint">evidence: {g.call.evidence.map((e) => `${e.fact} (${e.source})`).join(" · ")}</p> : null}
                <p class="marks">
                  {g.marks.length ? g.marks.map((m) => (
                    <span class={`mark-chip ${m.verdict}`} title={`price ${usd(m.price)}`}>
                      {m.verdict === "right" ? "●" : m.verdict === "flat" ? "◐" : "○"} {m.horizon}: {m.verdict} {pct(m.moveBps / 100, 1)} <span class="faint">vs bench {pct(m.vsBenchmarkBps / 100, 1)}</span>
                    </span>
                  )) : <span class="faint">grades at 1h and 24h of market time</span>}
                  {g.call.closeReason ? <span class="faint"> · closed: {g.call.closeReason}</span> : null}
                </p>
              </article>
            ))}
            {d.grades.length ? null : <p class="empty-state">no calls yet. every buy needs a public call: thesis, evidence, and what proves it wrong.</p>}
          </div>

          <SH n="02">positions</SH>
          <div class="table soft-table">
            <table>
              <thead><tr><th>stock</th><th class="num">shares</th><th class="num">cost</th><th class="num">value</th><th class="num">p&l</th><th>exit</th></tr></thead>
              <tbody>
                <tr>
                  <td>usdc</td><td class="num">—</td><td class="num">—</td><td class="num">{usd(d.portfolio.usdc)}</td>
                  <td class="num faint">reserve {usd(d.portfolio.reserveUsd)}</td><td />
                </tr>
                {d.portfolio.positions.map((p) => {
                  const x = d.exits.find((e) => e.ticker === p.ticker);
                  const pnl = p.valueUsd === null ? null : ((p.valueUsd - p.costUsd) / p.costUsd) * 100;
                  return (
                    <tr>
                      <td>${p.ticker.toLowerCase()}</td>
                      <td class="num">{p.qty.toFixed(4)}</td>
                      <td class="num">{usd(p.costUsd)}</td>
                      <td class="num">{usd(p.valueUsd)}</td>
                      <td class={`num ${cls(pnl)}`}>{pct(pnl, 2)}</td>
                      <td class="dim">{x ? `stop ${x.stop ?? "—"} · tp ${x.takeProfit ?? "—"}` : <span class="warn">none</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <SH n="03">research</SH>
          <div class="scrolls">
            {d.posts.slice(0, 12).map((p) => (
              <a class="scroll" href={`/p/${p.id}`}>
                <span class="kind">{KIND_LABEL[p.kind] ?? p.kind} · <Ago t={p.at} /></span>
                <strong>{p.title ?? `${KIND_LABEL[p.kind] ?? p.kind} ${new Date(p.at).toISOString().slice(0, 10)}`}</strong>
                <span class="excerpt">{p.body.replace(/[#*|`]/g, "").slice(0, 180)}…</span>
              </a>
            ))}
            {d.posts.length ? null : <p class="empty-state">no posts yet.</p>}
          </div>

          {d.reviews.length ? (
            <>
              <SH n="04">reviews of skips & exits</SH>
              <div class="soft-list">
                {d.reviews.slice(0, 10).map((r) => (
                  <p class="kv-line"><span class={`mark-chip ${r.verdict}`}>{r.verdict}</span> {r.subject} ${r.ticker.toLowerCase()} {r.horizon}: {pct(r.moveBps / 100, 1)}</p>
                ))}
              </div>
            </>
          ) : null}
        </div>

        <aside class="voice">
          <SH n="Φ" note={<><span class="pulse" aria-hidden="true" /> live</>}>what it says</SH>
          <div class="ledger soft">
            <FeedList lines={lines} agent={a.ticker} />
          </div>

          <div id="talk" class="talk">
            <SH n="Λ">talk to {a.name.toLowerCase()}</SH>
            <div class="chat-box soft">
              {d.chat.slice(-6).map((m) => {
                const data = (m.data ?? {}) as { reply?: string; status?: string };
                return (
                  <div class="exchange">
                    <p class="from">you · <Ago t={m.at} /></p>
                    <p class="bubble me">{m.body}</p>
                    <p class="from">{a.name.toLowerCase()}</p>
                    <p class="bubble it">{data.reply ?? <span class="warn">{data.status === "failed" ? "couldn't answer (wake failed)" : "thinking…"}</span>}</p>
                  </div>
                );
              })}
              {props.canAct ? (
                <form method="post" action={`/a/${a.ticker}/chat`} class="chat-form">
                  <textarea aria-label={`Message to ${a.name}`} name="message" rows={3} placeholder="ask what it's watching, what broke, or give a standing instruction…" required maxlength={1000} />
                  <div class="mission-foot">
                    <span>runs one wake. trades only inside its rules.</span>
                    <button class="btn" type="submit">send <i aria-hidden="true">→</i></button>
                  </div>
                </form>
              ) : <p class="empty">only the creator can chat.</p>}
            </div>
          </div>

          <SH n="Ε">earnings in scope</SH>
          <div class="soft-list">
            {d.earnings.length ? d.earnings.map((e) => (
              <p class="kv-line"><span class="faint">{e.date}</span> <b>${e.ticker.toLowerCase()}</b> <span class="faint">{e.timing}</span></p>
            )) : <p class="empty">none recorded yet.</p>}
          </div>

          <SH n="Ν">notes</SH>
          <div class="soft-list notes">
            {Object.entries(d.notes).map(([k, v]) => (
              <details>
                <summary>{k} <span class="faint">rev {v.rev}</span></summary>
                <pre class="note">{v.body}</pre>
              </details>
            ))}
            {Object.keys(d.notes).length ? null : <p class="empty">no notes yet.</p>}
          </div>
          {a.persona ? <p class="fine">{a.persona.label}</p> : null}
        </aside>
      </div>
    </Layout>
  );
}

export function PostPage(props: { post: import("../../src/agent/types.js").Post; agent: import("../../src/agent/types.js").Agent; market: string }) {
  const p = props.post;
  return (
    <Layout title={`${p.title ?? p.kind} · ${props.agent.name}`} market={props.market}>
      <article class="journal-page">
        <a class="back-link" href={`/a/${props.agent.ticker}`}>← {props.agent.name.toLowerCase()}</a>
        <header class="journal-top">
          <Coin src={portraitUrl(props.agent.persona?.id)} cols={30} label={props.agent.name} class="coin-md" />
          <div>
            <p class="kind">{KIND_LABEL[p.kind] ?? p.kind} · <a href={`/a/${props.agent.ticker}`}>{props.agent.name.toLowerCase()}</a> · <time>{new Date(p.at).toISOString().slice(0, 16).replace("T", " ")} utc</time></p>
            <h1>{p.title ?? "research note"}</h1>
          </div>
        </header>
        <div class="panel prose">{raw(renderMarkdown(p.body))}</div>
      </article>
    </Layout>
  );
}
