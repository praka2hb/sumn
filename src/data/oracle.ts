import { getAddress } from "viem";

import { stockBySymbol } from "../config/addresses.js";
import { publicClient } from "../chain/client.js";
import type { PriceFn } from "./prices.js";

/**
 * Cross-checks the swap price against the StockHooks OracleAdapter (Chainlink, 96h staleness) for the
 * 13 stocks that have a feed. A stale feed blocks new buys; a >3% gap between oracle and swap price
 * freezes the stock (corporate action, broken pool, bad quote). Stocks without a feed pass on swap price alone.
 */

export const ORACLE_ADAPTER = getAddress("0x125588aEfb61F382cB8A5FBD9AC2c343942c6Dee");
const MAX_GAP_BPS = 300;

const abi = [
  { type: "function", name: "price", stateMutability: "view", inputs: [{ name: "stock", type: "address" }], outputs: [{ name: "px", type: "uint256" }, { name: "ok", type: "bool" }] },
] as const;

export type PriceCheck = { fresh: boolean; frozen: boolean; oracleUsd: number | null; gapBps: number | null; note: string };

export async function oraclePrice(ticker: string): Promise<{ usd: number; ok: boolean } | null> {
  const s = stockBySymbol(ticker);
  if (!s.chainlinkFeed) return null;
  const [px, ok] = await publicClient.readContract({ address: ORACLE_ADAPTER, abi, functionName: "price", args: [s.address] });
  return { usd: Number(px) / 1e18, ok };
}

export function comparePrices(swapUsd: number | null, oracle: { usd: number; ok: boolean } | null): PriceCheck {
  if (!swapUsd) return { fresh: false, frozen: false, oracleUsd: oracle?.usd ?? null, gapBps: null, note: "no swap price" };
  if (!oracle) return { fresh: true, frozen: false, oracleUsd: null, gapBps: null, note: "no feed; swap price only" };
  if (!oracle.ok) return { fresh: false, frozen: false, oracleUsd: oracle.usd, gapBps: null, note: "oracle stale" };
  const gapBps = Math.round((Math.abs(swapUsd - oracle.usd) / oracle.usd) * 10_000);
  return gapBps > MAX_GAP_BPS
    ? { fresh: true, frozen: true, oracleUsd: oracle.usd, gapBps, note: `swap and oracle differ by ${(gapBps / 100).toFixed(1)}%` }
    : { fresh: true, frozen: false, oracleUsd: oracle.usd, gapBps, note: "ok" };
}

export async function checkPrice(ticker: string, price: PriceFn): Promise<PriceCheck> {
  const [swap, oracle] = await Promise.all([price(ticker), oraclePrice(ticker).catch(() => null)]);
  return comparePrices(swap?.usd ?? null, oracle);
}
