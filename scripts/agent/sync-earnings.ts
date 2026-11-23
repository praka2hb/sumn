/**
 * Optional: pull upcoming earnings dates for every agent's scope from Finnhub (free key) into the calendar.
 * Agents also record dates themselves from research (record_earnings_date); this fills the gaps.
 *   FINNHUB_API_KEY=... pnpm agent:sync-earnings
 */
import "dotenv/config";

import type { EarningsEvent } from "../../src/agent/types.js";
import { agents, events } from "../../src/store/db.js";

const key = process.env.FINNHUB_API_KEY;
if (!key) {
  console.log("FINNHUB_API_KEY not set; nothing to sync (agents still record dates from research).");
  process.exit(0);
}
const tickers = [...new Set(agents.all().flatMap((a) => a.scope))];
const from = new Date().toISOString().slice(0, 10);
const to = new Date(Date.now() + 60 * 86400_000).toISOString().slice(0, 10);
let n = 0;
for (const t of tickers) {
  const url = `https://finnhub.io/api/v1/calendar/earnings?from=${from}&to=${to}&symbol=${t}&token=${key}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    console.log(`${t}: finnhub ${res.status}`);
    continue;
  }
  const json = (await res.json()) as { earningsCalendar?: { date: string; hour: string; symbol: string }[] };
  for (const e of json.earningsCalendar ?? []) {
    const ev: EarningsEvent = { id: `${t}:${e.date}`, ticker: t, date: e.date, timing: e.hour === "bmo" ? "bmo" : e.hour === "amc" ? "amc" : "unknown", source: "finnhub", recordedBy: "sync" };
    events.save(ev);
    n++;
    console.log(`${t} ${e.date} ${ev.timing}`);
  }
}
console.log(`synced ${n} events for ${tickers.length} tickers`);
