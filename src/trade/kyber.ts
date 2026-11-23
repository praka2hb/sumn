import { getAddress, type Address, type Hex } from "viem";

import { KYBER_ROUTER } from "../config/addresses.js";

const API = "https://aggregator-api.kyberswap.com/base/api/v1";
const clientId = () => process.env.KYBER_CLIENT_ID || "stock-agents";
const headers = () => ({ Accept: "application/json", "Content-Type": "application/json", "X-Client-Id": clientId() });

type RouteSummary = {
  tokenIn: string;
  amountIn: string;
  amountInUsd: string;
  tokenOut: string;
  amountOut: string;
  amountOutUsd: string;
  route: { pool: string; exchange: string }[][];
  [k: string]: unknown;
};

export type Quote = {
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  amountOut: bigint;
  amountInUsd: number;
  amountOutUsd: number;
  /** (in$ - out$) / in$, in bps. Includes pool fees and price impact. */
  lossBps: number;
  venues: string[];
  routeSummary: RouteSummary;
  quotedAt: number;
};

export type BuiltSwap = Quote & { router: Address; data: Hex; minOut: bigint };

function err(json: { message?: string; code?: number; requestId?: string }, fallback: string) {
  return new Error(`kyber: ${json.message || fallback}${json.code ? ` (code ${json.code})` : ""}`);
}

export async function quote(tokenIn: Address, tokenOut: Address, amountIn: bigint, origin: Address): Promise<Quote> {
  const url = new URL(`${API}/routes`);
  url.searchParams.set("tokenIn", tokenIn);
  url.searchParams.set("tokenOut", tokenOut);
  url.searchParams.set("amountIn", amountIn.toString());
  url.searchParams.set("origin", origin);
  const res = await fetch(url, { headers: headers() });
  const json = (await res.json()) as { data?: { routeSummary?: RouteSummary; routerAddress?: string }; message?: string; code?: number };
  const rs = json.data?.routeSummary;
  if (!res.ok || !rs) throw err(json, "no route");
  if (json.data?.routerAddress && getAddress(json.data.routerAddress) !== KYBER_ROUTER) {
    throw new Error(`kyber: unexpected router ${json.data.routerAddress}`);
  }
  const inUsd = Number(rs.amountInUsd);
  const outUsd = Number(rs.amountOutUsd);
  return {
    tokenIn,
    tokenOut,
    amountIn,
    amountOut: BigInt(rs.amountOut),
    amountInUsd: inUsd,
    amountOutUsd: outUsd,
    lossBps: inUsd > 0 ? Math.round(((inUsd - outUsd) / inUsd) * 10_000) : 10_000,
    venues: [...new Set(rs.route.flat().map((h) => h.exchange))],
    routeSummary: rs,
    quotedAt: Date.now(),
  };
}

/** Builds the swap with sender = recipient = the agent wallet. Never another recipient. */
export async function build(q: Quote, wallet: Address, slippageBps: number): Promise<BuiltSwap> {
  const res = await fetch(`${API}/route/build`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      routeSummary: q.routeSummary,
      sender: wallet,
      recipient: wallet,
      origin: wallet,
      slippageTolerance: slippageBps,
      enableGasEstimation: false,
      source: clientId(),
    }),
  });
  const json = (await res.json()) as {
    data?: { data?: string; routerAddress?: string; amountOut?: string; transactionValue?: string };
    message?: string;
    code?: number;
  };
  const d = json.data;
  if (!res.ok || !d?.data || !d.routerAddress) throw err(json, "build failed");
  if (getAddress(d.routerAddress) !== KYBER_ROUTER) throw new Error(`kyber: unexpected router ${d.routerAddress}`);
  if (d.transactionValue && BigInt(d.transactionValue) !== 0n) throw new Error("kyber: swap wants ETH value");
  const out = BigInt(d.amountOut ?? q.amountOut);
  return { ...q, amountOut: out, router: KYBER_ROUTER, data: d.data as Hex, minOut: (out * BigInt(10_000 - slippageBps)) / 10_000n };
}
