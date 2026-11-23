import { encodeFunctionData, erc20Abi, maxUint256, type Address, type Hex } from "viem";

import { KYBER_ROUTER } from "../config/addresses.js";
import { erc20Allowance, erc20Balance, publicClient } from "../chain/client.js";
import { sendFromAgent } from "../wallet/privy.js";
import { build, type BuiltSwap, type Quote } from "./kyber.js";

export type Fill = {
  status: "filled" | "simulated";
  approveTx?: Hex;
  swapTx?: Hex;
  sent: bigint;
  expectedOut: bigint;
  received: bigint; // measured from balances, not the quote
  swap: BuiltSwap;
};

/**
 * Executes a swap that the guard already approved. Approve (once) + swap from the agent wallet.
 * With send = false it only simulates the swap call (eth_call) from the agent wallet.
 */
export async function executeSwap(params: {
  agent: { walletId: string; address: Address };
  quote: Quote;
  slippageBps: number;
  idempotencyKey: string;
  send: boolean;
}): Promise<Fill> {
  const { agent, quote, slippageBps, idempotencyKey, send } = params;
  const swap = await build(quote, agent.address, slippageBps);
  const allowance = await erc20Allowance(quote.tokenIn, agent.address, KYBER_ROUTER);

  if (!send) {
    if (allowance >= quote.amountIn) {
      await publicClient.call({ account: agent.address, to: swap.router, data: swap.data });
    }
    return { status: "simulated", sent: quote.amountIn, expectedOut: swap.amountOut, received: 0n, swap };
  }

  let approveTx: Hex | undefined;
  if (allowance < quote.amountIn) {
    approveTx = await sendFromAgent({
      walletId: agent.walletId,
      to: quote.tokenIn,
      data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [KYBER_ROUTER, maxUint256] }),
      idempotencyKey: `${idempotencyKey}:approve`,
    });
  }

  const before = await erc20Balance(quote.tokenOut, agent.address);
  const swapTx = await sendFromAgent({ walletId: agent.walletId, to: swap.router, data: swap.data, idempotencyKey });
  const after = await erc20Balance(quote.tokenOut, agent.address);
  const received = after - before;
  if (received < swap.minOut) {
    throw new Error(`fill below minOut: received ${received}, minOut ${swap.minOut} (tx ${swapTx})`);
  }
  return { status: "filled", approveTx, swapTx, sent: quote.amountIn, expectedOut: swap.amountOut, received, swap };
}
