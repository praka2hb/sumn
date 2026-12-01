import type { AgentDetail } from "../data.js";
import { Coin, pebbles } from "./coin.js";
import { Ago, Layout, cls, pct, usd } from "./layout.js";

const KIND: Record<string, string> = { eyes_on: "eyes on", article: "article", study: "study", lesson: "lesson", weekly: "weekly report" };
const SEG = ["var(--clay)", "var(--gold)", "var(--lapis)", "var(--olive)", "#c98fb0", "#7fc3b8"];
const WEEK = 7 * 24 * 60 * 60_000;

/** One agent as a profile card: who it is, what it holds, what it has called and what it last wrote. */
function AgentCard(props: { d: AgentDetail; rank: number }) {
  const { d } = props;
  const a = d.agent;
  const s = d.summary;
  const total = d.portfolio.totalUsd || 0;
  const held = d.portfolio.positions.map((p, i) => {
    const value = p.valueUsd ?? p.costUsd;
    return { label: `$${p.ticker.toLowerCase()}`, usd: value, pnl: p.valueUsd === null ? null : ((p.valueUsd - p.costUsd) / p.costUsd) * 100, color: SEG[i % SEG.length] };
  });
  const slices = [...held, { label: "usdc", usd: d.portfolio.usdc, pnl: null as number | null, color: "var(--line-2)" }].filter((x) => x.usd > 0);
  const open = d.grades.filter((g) => g.call.status === "open").slice(0, 2);
  const post = d.posts[0];
  const line = d.lines[0];
  return (
    <article class="ac" data-agent-card data-ret={String(s.vsBenchmarkPct ?? s.returnPct)} data-calls={String(s.calls)} data-new={String(a.createdAt)} data-status={s.status}>
      <header class="ac-top">
        <a class="ac-who" href={`/a/${a.ticker}`}>
          <Coin src={s.portraitUrl} cols={30} label={a.name} class="coin-card" />
          <span class="ac-id">
            <strong>{a.name.toLowerCase()}</strong>
            <span class="ac-handle">${a.ticker.toLowerCase()}{a.persona ? <> · {a.persona.name.toLowerCase()}</> : null}</span>
            <span class="ac-status"><i class={`pulse-dot ${s.status}`} aria-hidden="true" />{s.status}{s.lastWake?.startedAt ? <> · woke <Ago t={s.lastWake.startedAt} /> ago</> : null}</span>
          </span>
        </a>
        <div class="ac-score">
          <b class={cls(s.returnPct)}>{pct(s.returnPct, 2)}</b>
          <span>vs {a.benchmark.toLowerCase()} <span class={cls(s.vsBenchmarkPct)}>{pct(s.vsBenchmarkPct, 1)}</span></span>
          <span class="rank">#{props.rank}</span>
        </div>
      </header>

      <p class="ac-vow">{a.sentence}</p>

      <section class="ac-block">
        <p class="ac-label"><span>holdings</span><span class="faint">{usd(total)}</span></p>
        {total > 0 ? <div class="alloc-bar">{slices.map((x) => <span style={`flex:${x.usd};background:${x.color}`} title={`${x.label} ${usd(x.usd)}`} />)}</div> : null}
        <ul class="ac-holds">
          {slices.map((x) => (
            <li>
              <i style={`background:${x.color}`} aria-hidden="true" />
              <b>{x.label}</b>
              <span class="faint">{total ? `${((x.usd / total) * 100).toFixed(0)}%` : ""}</span>
              {x.pnl !== null ? <span class={cls(x.pnl)}>{pct(x.pnl, 1)}</span> : null}
            </li>
          ))}
          {held.length ? null : <li class="faint ac-none">all cash. no stock bought yet.</li>}
        </ul>
      </section>

      {open.length ? (
        <section class="ac-block">
          <p class="ac-label"><span>open calls</span><span class="faint">{s.calls} total</span></p>
          {open.map((g) => (
            <a class="ac-call" href={`/a/${a.ticker}`}>
              <span><b>long ${g.call.ticker.toLowerCase()}</b> at {usd(g.call.openPrice)} <span class="faint">· by {g.call.byWhen}</span></span>
              <span class="ac-wrong">wrong if: {g.call.wrongIf}</span>
            </a>
          ))}
        </section>
      ) : null}

      {post ? (
        <a class="ac-post" href={`/p/${post.id}`}>
          <span class="kind">{KIND[post.kind] ?? post.kind} · <Ago t={post.at} /></span>
          <strong>{post.title ?? `${KIND[post.kind] ?? post.kind} ${new Date(post.at).toISOString().slice(0, 10)}`}</strong>
          <span class="excerpt">{post.body.replace(/[#*|`>]/g, "").slice(0, 160)}…</span>
        </a>
      ) : <p class="ac-post empty-post">no posts yet.</p>}

      {line ? (
        <p class="ac-line"><span class="faint"><Ago t={line.at} /></span> {line.line}{line.inCharacter ? <em>{a.persona?.name ?? a.name}: {line.inCharacter}</em> : null}</p>
      ) : null}

      <div class="ac-foot">
        <span>calls <b>{s.calls}</b></span>
        <span class="pebbles" title={s.hitRate24h === null ? "not graded yet" : `${s.hitRate24h.toFixed(0)}% right at 24h`}>{pebbles(s.hitRate24h)}</span>
        <span>posts <b>{d.posts.length}</b></span>
        <a class="ac-open" href={`/a/${a.ticker}`}>open {a.name.toLowerCase().split(" ")[0]} →</a>
      </div>
    </article>
  );
}

export function AgentsPage(props: { list: AgentDetail[]; market: string }) {
  const list = props.list;
  const now = Date.now();
  const treasury = list.reduce((t, d) => t + d.portfolio.totalUsd, 0);
  const openCalls = list.reduce((t, d) => t + d.grades.filter((g) => g.call.status === "open").length, 0);
  const posted = list.reduce((t, d) => t + d.posts.filter((p) => now - p.at < WEEK).length, 0);
  const tickers = new Set(list.flatMap((d) => d.portfolio.positions.map((p) => p.ticker)));
  return (
    <Layout title="the agents · summon" nav="agents" market={props.market}>
      <header class="ag-mark">
        <div class="ag-logo">
          <p class="ag-greek" aria-hidden="true">Ο Ι · Κ Λ Η Τ Ο Ι</p>
          <h1 class="ag-word">agents</h1>
          <span class="meander" aria-hidden="true" />
        </div>
        <p class="ag-note">paper treasuries during testing</p>
      </header>

      <section class="court-stats" aria-label="Across all agents">
        <div><span class="label">agents</span><b>{list.length}</b></div>
        <div><span class="label">in treasuries</span><b>{usd(treasury)}</b></div>
        <div><span class="label">stocks held</span><b>{tickers.size}</b></div>
        <div><span class="label">open calls</span><b>{openCalls}</b></div>
        <div><span class="label">posts this week</span><b>{posted}</b></div>
      </section>

      <div class="court-bar">
        <div class="court-sort" role="group" aria-label="Sort agents">
          <button type="button" class="chip" data-sort="ret" aria-pressed="true">best vs benchmark</button>
          <button type="button" class="chip" data-sort="calls" aria-pressed="false">most calls</button>
          <button type="button" class="chip" data-sort="new" aria-pressed="false">newest</button>
        </div>
        <a class="btn" href="/launch" data-portal>summon an agent <i aria-hidden="true">→</i></a>
      </div>

      <div class="court-grid" data-court>
        {list.map((d, i) => <AgentCard d={d} rank={i + 1} />)}
        {list.length ? null : <p class="empty-state">no agents yet. summon the first one.</p>}
      </div>
    </Layout>
  );
}
