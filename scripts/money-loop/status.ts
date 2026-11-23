/** Read-only: shows the loop state, balances, pending fees and a sample stock quote. Safe to run any time. */
import { formatUnits, getAddress } from "viem";

import { AGENT_COIN, STOCKHOOKS, USDC, stockBySymbol } from "../../src/config/addresses.js";
import { factoryAbi } from "../../src/chain/abis/index.js";
import { erc20Balance, publicClient } from "../../src/chain/client.js";
import { pendingFees } from "../../src/coin/fees.js";
import { marketState } from "../../src/market/clock.js";
import { quote } from "../../src/trade/kyber.js";
import { load } from "./_state.js";

const s = load();
const usd = (v: bigint) => `$${formatUnits(v, 6)}`;
console.log("state:", s);
console.log("market:", marketState(new Date()));

const allowed = await publicClient.readContract({ address: STOCKHOOKS.factory, abi: factoryAbi, functionName: "allowedStock", args: [USDC] });
console.log(`factory allows USDC: ${allowed} · agent share ${AGENT_COIN.agentShareBps} bps of the fee`);

if (s.agentAddress) {
  const a = getAddress(s.agentAddress);
  console.log(`agent USDC: ${usd(await erc20Balance(USDC, a))} · ETH: ${formatUnits(await publicClient.getBalance({ address: a }), 18)}`);
}
if (s.poolId) {
  const p = await pendingFees(s.poolId);
  console.log(`pending fees: agent ${usd(p.agent)} · basket ${usd(p.basket)} · vault ${usd(p.vault)}`);
}
const nvda = stockBySymbol("NVDA");
const q = await quote(USDC, nvda.address, 10_000_000n, s.agentAddress ?? "0x0000000000000000000000000000000000000001");
console.log(`sample quote: $10 USDC -> ${formatUnits(q.amountOut, nvda.decimals)} NVDAc ($${q.amountOutUsd.toFixed(3)}), loss ${q.lossBps} bps via ${q.venues.join(", ")}`);
