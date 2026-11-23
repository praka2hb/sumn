/**
 * Step 5: the agent swaps USDC -> stock (and back) from its Privy wallet, through the guard.
 *   pnpm loop:swap --stock NVDA --usd 1                 # quote + guard + simulate
 *   pnpm loop:swap --stock NVDA --usd 1 --send          # buy on Base
 *   pnpm loop:swap --stock NVDA --sell all --send       # sell the whole position back to USDC
 * Market hours: the guard blocks new buys while the US market is closed (pass --ignore-hours to test anyway).
 */
import { formatUnits, getAddress, parseUnits } from "viem";

import { TRADABLE_STOCKS, USDC, stockBySymbol } from "../../src/config/addresses.js";
import { erc20Balance } from "../../src/chain/client.js";
import { checkTrade } from "../../src/guard/guard.js";
import { isUsMarketOpen } from "../../src/market/clock.js";
import { executeSwap } from "../../src/trade/execute.js";
import { quote } from "../../src/trade/kyber.js";
import { arg, banner, load, need, SEND } from "./_state.js";

banner("Agent swap through the guard");
const s = load();
const agent = { walletId: need(s.walletId, "walletId"), address: getAddress(need(s.agentAddress, "agent wallet")) };
const stock = stockBySymbol(arg("stock", "NVDA")!);
const sellArg = arg("sell");
const side: "buy" | "sell" = sellArg ? "sell" : "buy";

const usdc = await erc20Balance(USDC, agent.address);
const held = await erc20Balance(stock.address, agent.address);
console.log(`agent ${agent.address}: ${formatUnits(usdc, 6)} USDC, ${formatUnits(held, stock.decimals)} ${stock.symbol}`);

const amountIn = side === "buy" ? parseUnits(arg("usd", "1")!, 6) : sellArg === "all" ? held : parseUnits(sellArg!, stock.decimals);
if (amountIn === 0n) throw new Error("nothing to swap");
const [tokenIn, tokenOut] = side === "buy" ? [USDC, stock.address] : [stock.address, USDC];
const q = await quote(tokenIn, tokenOut, amountIn, agent.address);
console.log(`quote: ${q.amountInUsd.toFixed(4)}$ in -> ${q.amountOutUsd.toFixed(4)}$ out, loss ${q.lossBps} bps via ${q.venues.join(", ")}`);

// Value of the current position, from a quote of selling it (marks at executable price).
const heldUsd = held > 0n ? (await quote(stock.address, USDC, held, agent.address)).amountOutUsd : 0;
const callId = "money-loop-test-call";
const verdict = checkTrade({
  side,
  stock: stock.address,
  amountUsd: side === "buy" ? q.amountInUsd : q.amountOutUsd,
  callId,
  calls: [{ id: callId, stock: stock.address, side: "long", status: "open" }],
  scope: TRADABLE_STOCKS.map((t) => t.address),
  tradable: TRADABLE_STOCKS.map((t) => t.address),
  treasury: { usdc: Number(formatUnits(usdc, 6)), reserveUsd: 0, positionsUsd: { [stock.address.toLowerCase()]: heldUsd } },
  boughtTodayUsd: 0,
  market: { open: process.argv.includes("--ignore-hours") || isUsMarketOpen(new Date()), priceFresh: true, priceFrozen: false },
  quote: { lossBps: q.lossBps, quotedAt: q.quotedAt },
  now: Date.now(),
  killSwitch: false,
  limits: { maxTradeUsd: 25 },
});
console.log("guard:", verdict);
if (!verdict.ok) process.exit(1);

const fill = await executeSwap({ agent, quote: q, slippageBps: 100, idempotencyKey: `loop:${side}:${stock.ticker}:${Date.now()}`, send: SEND });
console.log(
  fill.status === "filled"
    ? `filled: swap ${fill.swapTx}${fill.approveTx ? ` (approve ${fill.approveTx})` : ""}; received ${fill.received} (expected ${fill.expectedOut})`
    : `simulated: would receive ~${fill.expectedOut} (min ${fill.swap.minOut})${fill.swap ? "" : ""}`,
);
