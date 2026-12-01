/**
 * Re-checks every Coinbase tokenized stock in circulation for a tradable USDC route on Base and rewrites
 * src/config/tradable-stocks.json. Run whenever Coinbase lists more stocks.
 *
 * A stock is tradable when KyberSwap can sell $PROBE of USDC into it AND sell the stock back, each with
 * <= MAX_LOSS_BPS loss (pool fees + price impact). Existing entries are kept as they are unless --recheck.
 *
 * Usage: pnpm tsx scripts/dev/sync-stocks.ts [--write] [--recheck]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { getAddress, type Address } from "viem";

import { USDC } from "../../src/config/addresses.js";
import { quote } from "../../src/trade/kyber.js";

const API = "https://api.coinbase.com/v1/tokenized-stocks";
const FILE = new URL("../../src/config/tradable-stocks.json", import.meta.url);
const PROBE = 1_000_000_000n; // $1,000 USDC
const MAX_LOSS_BPS = 150;
const ORIGIN = "0x5fA59300b772D54451e6921c4a0db8FD3dDAD8cE" as Address;
const FEEDS = new Set(["NVDAc", "TSLAc", "AAPLc", "MSFTc", "GOOGLc", "AMZNc", "METAc", "MSTRc", "SPCXc", "SNDKc", "CRCLc", "INTCc", "ANTc"]);
const write = process.argv.includes("--write");
const recheck = process.argv.includes("--recheck");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type CbToken = { contract_address: string; symbol: string; name: string; decimals: number; total_supply?: number | string };
type Entry = { symbol: string; ticker: string; name: string; address: string; decimals: number; chainlinkFeed: boolean; usdcPool: string };

const tokens: CbToken[] = [];
for (let page = 0, tok = ""; page < 50; page++) {
  const res = await fetch(tok ? `${API}?page_token=${encodeURIComponent(tok)}` : API, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`coinbase HTTP ${res.status}`);
  const j = (await res.json()) as { tokens: CbToken[]; next_page_token?: string };
  tokens.push(...j.tokens);
  tok = j.next_page_token ?? "";
  if (!tok) break;
}

const current = JSON.parse(readFileSync(FILE, "utf8")) as { _note: string; stocks: Entry[] };
const known = new Map(current.stocks.map((s) => [s.address.toLowerCase(), s]));
const seen = new Set<string>();
const live = tokens.filter((t) => Number(t.total_supply) > 0 && /^0x[0-9a-fA-F]{40}$/.test(t.contract_address) && !seen.has(t.contract_address.toLowerCase()) && seen.add(t.contract_address.toLowerCase()));
console.log(`${tokens.length} Coinbase stocks, ${live.length} in circulation, ${known.size} already tradable`);

const keep: Entry[] = [];
const added: Entry[] = [];
for (const t of live) {
  const addr = getAddress(t.contract_address);
  const prev = known.get(addr.toLowerCase());
  if (prev && !recheck) {
    keep.push(prev);
    continue;
  }
  try {
    const buy = await quote(USDC, addr, PROBE, ORIGIN);
    await sleep(250);
    const sell = await quote(addr, USDC, buy.amountOut, ORIGIN);
    await sleep(250);
    const hops = buy.routeSummary.route;
    const direct = hops.find((path) => path.length === 1 && /^0x[0-9a-fA-F]{40}$/.test(path[0].pool))?.[0];
    const ok = buy.lossBps <= MAX_LOSS_BPS && sell.lossBps <= MAX_LOSS_BPS && direct;
    console.log(`${ok ? "OK  " : "skip"} ${t.symbol.padEnd(8)} buy ${buy.lossBps}bps sell ${sell.lossBps}bps via ${buy.venues.join("/")}`);
    if (!ok) continue;
    const entry: Entry = {
      symbol: t.symbol,
      ticker: t.symbol.replace(/c$/, ""),
      name: t.name.replace(/^The /, "").replace(/ Inc\. (?=Class)/, " ").replace(/,? (Inc|Corp|Corporation|Incorporated|PBC|Ltd|plc|N\.V\.|Co|Company)\.?$/i, "").replace(/,$/, ""),
      address: addr,
      decimals: t.decimals,
      chainlinkFeed: FEEDS.has(t.symbol),
      usdcPool: getAddress(direct.pool),
    };
    (prev ? keep : added).push(prev ? { ...prev, usdcPool: entry.usdcPool } : entry);
  } catch (e) {
    console.log(`skip ${t.symbol.padEnd(8)} ${(e as Error).message}`);
    await sleep(250);
  }
}

console.log(`\n${added.length} new: ${added.map((s) => s.ticker).join(", ") || "none"}`);
if (write) {
  const today = new Date().toISOString().slice(0, 10);
  const out = {
    _note: `Tradable universe: Coinbase tokenized stocks on Base with a direct USDC route that loses <= ${MAX_LOSS_BPS}bps on a $1K round trip via KyberSwap. Regenerate with scripts/dev/sync-stocks.ts (last run ${today}).`,
    stocks: [...keep, ...added],
  };
  writeFileSync(FILE, JSON.stringify(out, null, 1) + "\n");
  console.log(`wrote ${out.stocks.length} stocks to src/config/tradable-stocks.json`);
}
