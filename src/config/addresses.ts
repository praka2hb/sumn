import { getAddress, type Address } from "viem";

import tradable from "./tradable-stocks.json" with { type: "json" };

export const CHAIN_ID = 8453; // Base

export const USDC = getAddress("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
export const USDC_DECIMALS = 6;

/** StockHooks redeploy with agent fees (verified on Base 2026-11-23). USDC is allowlisted on the factory. */
export const STOCKHOOKS = {
  factory: getAddress("0xE6BE739083Fcdca6b939d06D3d2A0D4Fe421025d"),
  hook: getAddress("0x422fd2bCF6a6a19A7E2a63b2a4DDA83Ba4d728Cc"),
  router: getAddress("0xd20934F609f01fBf8504bF228F74EceFfea8aEc1"),
  poolManager: getAddress("0x498581fF718922c3f8e6A244956aF099B2652b2b"),
} as const;

/** KyberSwap MetaAggregationRouterV2 on Base: routes USDC <-> tokenized stocks. */
export const KYBER_ROUTER = getAddress("0x6131B5fae19EA4f9D964eAc0408E4408b66337b5");

/** Agent coin defaults: Spawn-style split (agent 2/3 of the 1.5% fee = 1.0% of each trade, basket 1/3). */
export const AGENT_COIN = {
  agentShareBps: 6667,
  noVaultShare: true,
  minStartFdvUsd: 5_000,
  maxStartFdvUsd: 50_000,
  defaultStartFdvUsd: 10_000,
} as const;

/**
 * Agent coins launched on Bankr's contracts (src/coin/bankr.ts). Pips of volume: 10,000 = 1%.
 * Bankr's cut is 10% of the fee (half to the coin's holders) and can't be changed; the rest is ours to split.
 */
export const BANKR_COIN = {
  feePips: 15_000, // 1.5% per trade
  bankrPips: 1_500, // Bankr + holders: 10% of the fee
  platformPips: 3_500, // our launchpad payee: 0.35%
  agentPips: 10_000, // the agent wallet: 1.0%
  launchpadId: () => (process.env.BANKR_LAUNCHPAD_ID ? BigInt(process.env.BANKR_LAUNCHPAD_ID) : undefined),
} as const;

export type Stock = {
  symbol: string; // e.g. NVDAc
  ticker: string; // e.g. NVDA
  name: string;
  address: Address;
  decimals: number;
  chainlinkFeed: boolean;
  usdcPool: Address;
};

export const TRADABLE_STOCKS: Stock[] = tradable.stocks.map((s) => ({
  ...s,
  address: getAddress(s.address),
  usdcPool: getAddress(s.usdcPool),
}));

export function stockBySymbol(symbolOrTicker: string): Stock {
  // Accept "INTC" (ticker) or "INTCc" (token symbol). Match exactly first, so tickers ending in C still work.
  const raw = symbolOrTicker.trim();
  const stock =
    TRADABLE_STOCKS.find((s) => s.ticker.toUpperCase() === raw.toUpperCase()) ??
    TRADABLE_STOCKS.find((s) => s.symbol === raw) ??
    TRADABLE_STOCKS.find((s) => s.symbol.toUpperCase() === raw.toUpperCase());
  if (!stock) throw new Error(`not in the tradable universe: ${symbolOrTicker}`);
  return stock;
}

export function isTradableStock(address: string): boolean {
  return TRADABLE_STOCKS.some((s) => s.address.toLowerCase() === address.toLowerCase());
}
