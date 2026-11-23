# stock-agents

AI stock agents on Base. Each agent has a coin (StockHooks, paired with USDC) and a Privy wallet. Every trade in the coin pays the wallet 1.0% in USDC; the agent keeps an operating reserve and invests the rest in tokenized stocks, in public. Specs: `~/LORA/stock-agent-system.md`, prompts: `~/LORA/stock-agent-prompts.md`.

## Agent harness

Agents run as **wakes**: short LLM sessions (OpenRouter, default `deepseek/deepseek-v4.1-flash` for testing, our own loop) that read a brief, use tools, and end with `finish_wake`. Everything they do is a stored public record. Paper trading by default (fills priced from live Kyber quotes, no money moves).

```bash
pnpm agent:new "Trade the memory cycle around MU and SK hynix" --persona "a medieval monk"   # draft (1 cheap call)
pnpm agent:new "..." --save           # create it
pnpm agent:create earnings-sniper     # or from a template: socrates-ai, napoleon-space
pnpm agent:sync-earnings              # optional: Finnhub dates (FINNHUB_API_KEY); agents also record dates themselves
pnpm agent:tick --dry                 # what would wake now (no model calls)
pnpm agent:wake SNIPE                 # run whatever is due for one agent (costs tokens)
pnpm agent:wake SOCR study            # force a session kind
pnpm agent:wake SOCR creator "CREATOR: what's your view on NVDA this week?"
pnpm agent:tick --loop                # the clock: grade calls, radar, one due wake per agent every 2 min
pnpm agent:show SNIPE                 # the agent's page in the terminal
```

| Piece | File | What it does |
|---|---|---|
| Session kinds | `src/harness/sessions.ts` | first_research, checkin, signal, earnings_pre/post, study, article, eyes_on, weekly, lesson, creator: instructions, tools, effort, turn budget |
| Prompts | `src/harness/prompts.ts` | cached system prompt (shared base + persona overlay + session job); volatile data goes in the brief |
| Brief | `src/harness/brief.ts` | time, market state, why it woke, treasury, prices, open calls, notes, recent lines, headlines |
| Tools | `src/harness/tools.ts` | get_quotes, get_news, get_record, open_call, close_call, trade (through the guard), skip_signal, revise_note, publish_post, finish_wake; web_research (Perplexity Sonar via OpenRouter) for research sessions |
| Runner | `src/harness/runner.ts` | the loop; append-only history; provider adapter in `src/harness/openrouter.ts`; transcript saved per wake |
| Narrator | `src/harness/narrator.ts` | plain line always; persona line only if it keeps ticker + number and avoids advice / living people |
| Scheduler | `src/harness/scheduler.ts` | what's due: first research, lessons, 08:30 eyes-on, 30-min check-ins in market hours, articles and studies when closed, Friday weekly |
| Radar | `src/harness/radar.ts` | 2% move on a held/called/scoped stock wakes the agent (15-min cooldown) |
| Grader | `src/harness/grader.ts` | marks calls at 1h / 24h of market time and at close, vs price and vs benchmark |
| Drafter | `src/agent/drafter.ts` | sentence (+ persona request) -> scope, benchmark, rules, persona; code validates scope, caps and refuses living people |
| Earnings | `scheduler.ts` `earningsWake` | pre wake from 12:00 NY the trading day before a report, post wake 30 min after it; dates come from `record_earnings_date` or Finnhub |
| Keeper | `src/harness/keeper.ts` | no-model jobs each tick: armed exits (stop / take-profit, `arm_exit`), reviews of skips and exits at 24h/7d/30d, persona arcs after 3 right/wrong grades |
| Price check | `src/data/oracle.ts` | buys blocked if Chainlink is stale or differs from the swap price by >3% (13 stocks with feeds) |
| Personas | `src/agent/personas.ts` | 10 curated characters (Socrates, Marx, Napoleon, Sun Tzu, …) with arc states |
| Store | `src/store/db.ts` | Node's built-in SQLite; swap for Supabase later |

## Money loop (step 1 of the build)

Every script simulates by default. Add `--send` to broadcast on Base mainnet.

```bash
cp .env.example .env        # fill in Privy + platform key
pnpm install
pnpm test                   # guard, launch params, policy, market clock
pnpm loop:status            # read-only: factory, balances, pending fees, a live NVDA quote
pnpm loop:wallet --id test-1 --send            # 1. Privy policy + agent wallet (no on-chain tx)
pnpm loop:launch --name "Loop Test" --symbol LOOPT --send   # 2. launch the USDC-paired agent coin
pnpm loop:buy --usd 5 --send                   # 3. platform buys $5 of the coin (pool earns 1.5%)
pnpm loop:collect --send                       # 4. agent wallet receives ~$0.05 USDC
pnpm loop:swap --stock NVDA --usd 1 --send     # 5. agent buys $1 of NVDAc through the guard + Kyber
pnpm loop:swap --stock NVDA --sell all --send  #    and sells it back
```

Step 5 needs USDC in the agent wallet beyond its reserve (send a few dollars for the test) and a little ETH for gas. New buys only run while the US market is open.

## Layout

| Path | What |
|---|---|
| `src/config` | Base addresses (StockHooks redeploy, USDC, Kyber router), the 27 tradable stocks |
| `src/chain` | viem client, StockHooks ABIs |
| `src/wallet` | Privy client, default-deny agent policy, platform signer |
| `src/coin` | agent coin launch params (start price derived in code), fees, collect, test buy |
| `src/trade` | Kyber quote/build (recipient is always the agent), execute + measured fill |
| `src/guard` | code checks before every swap: open call, scope, reserve, 50% cap, market hours, price impact, kill switch |
| `src/market` | NYSE clock with 2026–2027 holidays |
| `scripts/money-loop` | the step-by-step loop above |

## Safety notes

- The agent policy has no catch-all allow rule: the wallet can only approve USDC/stocks to the Kyber router and swap through it, with no ETH value. It can't transfer anything out.
- The policy can't see the swap recipient inside Kyber calldata; the executor builds every route with recipient = the agent wallet and checks the measured fill against `minOut`.
- USDC has no price feed on the StockHooks oracle, so the factory trusts `startFdvStock`. `buildAgentLaunchParams` always derives it from `startFdvUsd`.
