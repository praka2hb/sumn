import type { Address, Hex } from "viem";

import { STOCKHOOKS, USDC } from "../config/addresses.js";
import { hookAbi, routerAbi } from "../chain/abis/index.js";
import { publicClient } from "../chain/client.js";

export type PendingFees = { agent: bigint; basket: bigint; vault: bigint };

export async function pendingFees(poolId: Hex): Promise<PendingFees> {
  const read = (fn: "pendingAgent" | "pendingBasket" | "pendingVault") =>
    publicClient.readContract({ address: STOCKHOOKS.hook, abi: hookAbi, functionName: fn, args: [poolId] }) as Promise<bigint>;
  const [agent, basket, vault] = await Promise.all([read("pendingAgent"), read("pendingBasket"), read("pendingVault")]);
  return { agent, basket, vault };
}

/** collect() is permissionless: the platform calls it to pay the agent its USDC share. */
export const collectCall = (poolId: Hex) => ({
  address: STOCKHOOKS.hook,
  abi: hookAbi,
  functionName: "collect" as const,
  args: [poolId] as const,
});

export type PoolKey = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };

export async function poolKeyOf(poolId: Hex): Promise<PoolKey> {
  return (await publicClient.readContract({
    address: STOCKHOOKS.hook,
    abi: hookAbi,
    functionName: "keyOf",
    args: [poolId],
  })) as PoolKey;
}

/** Router call to buy the coin with USDC (exact input). Used for the money-loop test buy. */
export function buyCoinCall(key: PoolKey, usdcIn: bigint, minOut: bigint, recipient: Address, deadline: bigint) {
  const zeroForOne = key.currency0.toLowerCase() === USDC.toLowerCase(); // USDC -> coin
  return {
    address: STOCKHOOKS.router,
    abi: routerAbi,
    functionName: "swapExactIn" as const,
    args: [key, zeroForOne, usdcIn, minOut, recipient, deadline] as const,
  };
}
