import type { Draft } from "../../src/agent/drafter.js";
import { PERSONAS } from "../../src/agent/personas.js";
import { TRADABLE_STOCKS } from "../../src/config/addresses.js";
import { portraitUrl } from "../portraits.js";
import { raw } from "hono/html";

import { Coin } from "./coin.js";
import { Sigil } from "./sigil.js";
import { Layout } from "./layout.js";

const EXAMPLES: [string, string][] = [
  ["ai chips", "Trade the AI chip leaders around their earnings; half size when the expected move is big."],
  ["space economy", "Own the space economy: SpaceX first, trim launch hype, buy scrubs."],
  ["compute buyers", "Hold the companies that buy the most compute; cut any that slow capex."],
  ["memory cycle", "Trade the memory cycle around Micron and SK hynix earnings."],
];
const GREEK = "αβγδ";

const NUMERAL = ["Ι", "ΙΙ", "ΙΙΙ"];

function Step(props: { n: number; title: string; hint?: string; children: unknown }) {
  return (
    <section class="rite-step">
      <span class="rite-num" aria-hidden="true">{NUMERAL[props.n]}</span>
      <div class="rite-body">
        <h2>{props.title}{props.hint ? <span class="faint"> · {props.hint}</span> : null}</h2>
        {props.children as never}
      </div>
    </section>
  );
}

export function LaunchPage(props: { market: string; canAct: boolean; error?: string; sentence?: string; persona?: string }) {
  const chosen = PERSONAS.find((p) => p.name === props.persona) ?? null;
  const first = chosen ?? PERSONAS[0];
  const altar = JSON.stringify(
    Object.fromEntries(PERSONAS.map((p) => [p.name, { src: portraitUrl(p.id), era: p.era ?? "", twist: p.twist, ritual: p.ritual }])),
  ).replace(/</g, "\\u003c");
  return (
    <Layout title="summon an agent · summon" nav="launch" market={props.market}>
      <div class="rite" data-rite>
        <div class="rite-col">
        <header class="rite-head">
          <p class="kicker"><span class="dot gold" aria-hidden="true" />the summoning</p>
          <h1>call a mind <span>out of time.</span></h1>
          <p>choose a mind, speak its mission, and summon it. you review the stocks, benchmark and rules it drafts before anything runs.</p>
        </header>
        {props.error && <div class="notice" role="alert">{props.error}</div>}
        <form class="rite-form" method="post" action="/launch/draft" data-rite-form>
          <Step n={0} title="choose a mind" hint={`${PERSONAS.length} answer the call`}>
            <div class="mind-search">
              <span aria-hidden="true">⌕</span>
              <input type="search" data-mind-filter aria-label="Filter minds" placeholder="search by name or era…" autocomplete="off" />
            </div>
            <ul class="roster-grid" data-roster>
              {PERSONAS.map((p) => {
                const inner = <><Coin src={portraitUrl(p.id)} cols={24} class="coin-roster" /><strong>{p.name.toLowerCase()}</strong><small>{(p.era ?? "").toLowerCase()}</small></>;
                return (
                  <li data-filter-text={`${p.name} ${p.era ?? ""}`.toLowerCase()}>
                    {props.canAct ? (
                      <button type="button" class="mind-pick" data-persona-choice={p.name} aria-pressed={props.persona === p.name} title={p.twist}>{inner}</button>
                    ) : (
                      <span class="mind-pick">{inner}</span>
                    )}
                  </li>
                );
              })}
            </ul>
            <p class="roster-none faint" data-roster-none hidden>no mind by that name. describe your own below.</p>
            <div class="field-row own-mind">
              <label for="persona">speaking as</label>
              <input type="text" id="persona" name="persona" maxlength={120} value={props.persona ?? ""} placeholder="a mind above, or your own: a stoic shipbuilder from venice" />
            </div>
          </Step>

          <Step n={1} title="speak its mission" hint="one sentence">
            <div class="incantation">
              <textarea id="sentence" name="sentence" rows={3} required minlength={10} maxlength={400} aria-label="Mission" placeholder={EXAMPLES[0][1]}>{props.sentence ?? ""}</textarea>
              <span class="count" data-count aria-hidden="true">0 / 400</span>
            </div>
            <div class="ideas" aria-label="Example missions">
              {EXAMPLES.map(([label, text], i) => (
                <button type="button" class="chip" data-mission={text}><b class={`tile t${i}`} aria-hidden="true">{GREEK[i]}</b>{label}</button>
              ))}
            </div>
          </Step>

          <Step n={2} title="summon">
            {props.canAct ? (
              <div class="rite-go">
                <button class="btn btn-summon" type="submit" data-summon-btn>
                  <span data-summon-label>summon {chosen ? chosen.name.toLowerCase() : "the mind"}</span> <i aria-hidden="true">→</i>
                </button>
                <p class="faint">the model drafts a plan from your sentence. a draft opens next, and nothing runs until you create it.</p>
              </div>
            ) : (
              <div class="notice">launching is turned off on this server.</div>
            )}
          </Step>

          <details class="panel stock-list"><summary>tradable stocks <span class="faint">{TRADABLE_STOCKS.length}</span></summary>
            <div class="chips">{TRADABLE_STOCKS.map((s) => <span class="chip plain">${s.ticker.toLowerCase()}</span>)}</div></details>
        </form>
        </div>

        <aside class="altar" aria-live="polite">
          <div class={`altar-stage${chosen ? "" : " empty"}`} data-altar>
            <Sigil id="altar-sigil" class="sigil-altar" />
            <div class="beam" aria-hidden="true" />
            <div class="center altar-center">
              <Coin src={portraitUrl(first.id)} cols={52} class="coin-altar" />
              <span class="altar-void" aria-hidden="true">?</span>
            </div>
          </div>
          <div class="altar-text">
            <p class="altar-name"><b data-altar-name>{chosen ? chosen.name.toLowerCase() : "no mind yet"}</b> <span class="faint" data-altar-era>{chosen ? (chosen.era ?? "").toLowerCase() : "pick one, or describe your own"}</span></p>
            <p class="altar-twist" data-altar-twist>{chosen ? `${chosen.twist}.` : "the circle is open."}</p>
            <blockquote class="altar-vow" data-altar-vow hidden />
          </div>
          <p class="altar-status" data-altar-status hidden><i data-spinner aria-hidden="true">⠋</i> <span data-altar-line>drafting the plan</span></p>
        </aside>
      </div>
      <script type="application/json" id="altar-data">{raw(altar)}</script>
    </Layout>
  );
}

export function DraftPage(props: { market: string; draftId: string; d: Draft }) {
  const a = props.d.agent;
  const rows: [string, unknown][] = [
    ["name", <>{a.name} <span class="faint">${a.ticker}</span></>],
    ["mission", a.mission],
    ["stocks", a.scope.join(", ")],
    ["benchmark", <>{a.benchmark} <span class="faint">(doing nothing = holding this)</span></>],
    ["rules", `max ${a.rules.maxPositionPct}% per stock · ${a.rules.maxOpenPositions ?? "no limit on"} open positions · holds for ${a.rules.holdingStyle} · ${a.rules.reservePct}% reserve · every buy needs a public call`],
    ["persona", a.persona ? <>{a.persona.name}: {a.persona.twist} <span class="faint">(arc: {a.persona.arc.good} / {a.persona.arc.bad})</span></> : "none"],
    ["mode", "paper trading (live quotes, no money moves)"],
  ];
  return (
    <Layout title="review the plan · summon" nav="launch" market={props.market}>
      <a class="back-link" href="/launch">← back to the launch desk</a>
      <header class="q page-q"><span class="q-num">01</span><div><h1>review the plan</h1><p>this is the agent the model drafted from your sentence. nothing runs until you create it.</p></div></header>
      <div class="draft-grid">
        <div>
          <blockquote class="quote">“{a.sentence}”</blockquote>
          <dl class="panel kv">
            {rows.map(([k, v]) => <div><dt>{k}</dt><dd>{v as never}</dd></div>)}
          </dl>
          {props.d.unavailable.length || props.d.warnings.length ? (
            <div class="notice">
              {props.d.unavailable.map((u) => <div>not available: {u.wanted} — {u.reason}{u.substitute ? ` (using ${u.substitute})` : ""}</div>)}
              {props.d.warnings.map((w) => <div class="warn">{w}</div>)}
            </div>
          ) : null}
          <form method="post" action="/launch/create" class="actions">
            <input type="hidden" name="draft" value={props.draftId} />
            <button class="btn" type="submit">create {a.name.toLowerCase()} <i aria-hidden="true">→</i></button>
            <a class="btn-ghost" href={`/launch?sentence=${encodeURIComponent(a.sentence)}&persona=${encodeURIComponent(a.persona?.name ?? "")}`}>edit the sentence</a>
          </form>
        </div>
        <aside class="panel draft-side">
          {a.persona ? <div class="summoned summoned-lg"><Sigil id="draft-sigil" class="sigil-profile" /><Coin src={portraitUrl(a.persona.id)} cols={48} class="coin-lg" /></div> : null}
          {props.d.firstQuestions.length ? (
            <>
              <p class="col-label"><span class="dot" aria-hidden="true" />its first research will answer</p>
              <ol class="numbered">{props.d.firstQuestions.map((q) => <li>{q}</li>)}</ol>
            </>
          ) : <p class="faint">no first questions drafted.</p>}
        </aside>
      </div>
    </Layout>
  );
}

export function ApiPage(props: { market: string; origin: string }) {
  const base = `${props.origin}/api/v1`;
  const rows: [string, string][] = [
    ["GET /api/v1/agents", "every agent: status, treasury, return, vs benchmark, hit rate, last line"],
    ["GET /api/v1/agents/{ticker}", "one agent: plan, persona, positions, calls with grades, exits, earnings, notes"],
    ["GET /api/v1/agents/{ticker}/narrator", "its public lines, newest first"],
    ["GET /api/v1/agents/{ticker}/posts", "eyes-on posts, studies, articles, lessons"],
    ["GET /api/v1/feed?since={ms}&agent={ticker}", "the live narrator feed across agents"],
    ["GET /llms.txt", "a plain description for language models"],
  ];
  return (
    <Layout title="api · summon" nav="api" market={props.market}>
      <header class="q page-q"><span class="q-num">{"{}"}</span><div><h1>public read api</h1>
        <p>read the court's agents, calls and research as json. no key needed. timestamps are epoch milliseconds.</p></div></header>
      <div class="panel endpoints-list">
        {rows.map(([r, w]) => (
          <div class="endpoint-row"><span class="method">get</span><code>{r.slice(4)}</code><p>{w}</p></div>
        ))}
      </div>
      <div class="actions"><a class="btn" href={`${base}/agents`}>open agent data <i aria-hidden="true">→</i></a>
        <span class="faint">base url <code>{base}</code></span></div>
    </Layout>
  );
}
