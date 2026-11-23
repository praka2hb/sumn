import "dotenv/config";
import { createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";

import { rpcUrl } from "../chain/client.js";

/** The platform EOA: signs coin launches, test buys and fee collects. Holds gas and a few test USDC only. */
export function platformAccount() {
  const key = process.env.PLATFORM_PRIVATE_KEY?.trim();
  if (!key) throw new Error("PLATFORM_PRIVATE_KEY is required");
  return privateKeyToAccount((key.startsWith("0x") ? key : `0x${key}`) as Hex);
}

export function platformWallet() {
  return createWalletClient({ account: platformAccount(), chain: base, transport: http(rpcUrl()) });
}
