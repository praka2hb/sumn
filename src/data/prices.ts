import { formatUnits } from "viem";

import { USDC, stockBySymbol } from "../config/addresses.js";
import { quote } from "../trade/kyber.js";

/**
 * Prices the agent can actually trade at: a $100 USDC -> stock quote through Kyber gives the
 * executable price per share (fees and impact included). Cached for 60 seconds.
 * Later: cross-check with Chainlink for the 13 stocks that have feeds, and freeze on mismatch.
 */

export type Price = { ticker: string; usd: number; at: number; source: "kyber" };

const PROBE_USD = 100n * 10n ** 6n;
const TTL_MS = 60_000;
const ORIGIN = "0x0000000000000000000000000000000000000001" as const;
const cache = new Map<string, Price>();

export type PriceFn = (ticker: string) => Promise<Price | null>;

export const livePrice: PriceFn = async (ticker) => {
  const key = ticker.toUpperCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit;
  let stock;
  try {
    stock = stockBySymbol(key);
  } catch {
    return null; // not tradable
  }
  try {
    const q = await quote(USDC, stock.address, PROBE_USD, ORIGIN);
    const shares = Number(formatUnits(q.amountOut, stock.decimals));
    if (!(shares > 0)) return null;
    const p: Price = { ticker: key, usd: 100 / shares, at: Date.now(), source: "kyber" };
    cache.set(key, p);
    return p;
  } catch {
    return null;
  }
};

export async function priceMany(tickers: string[], fn: PriceFn = livePrice): Promise<Record<string, Price | null>> {
  const uniq = [...new Set(tickers.map((t) => t.toUpperCase()))];
  const out = await Promise.all(uniq.map(async (t) => [t, await fn(t)] as const));
  return Object.fromEntries(out);
}
