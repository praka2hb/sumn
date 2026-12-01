import { createViemAccount } from "@privy-io/node/viem";
import { getAddress, type Address, type Hex, type TypedDataDomain } from "viem";

import { authorizationContext, privy } from "./privy.js";

/**
 * The minimal signing surface the agent's paid services need (Venice SIWE + x402).
 * Production: the agent's Privy server wallet (its policy decides what it may sign).
 * Tests: a local viem account.
 */
export type AgentSigner = {
  address: Address;
  signMessage: (message: string) => Promise<Hex>;
  signTypedData: (args: {
    domain: TypedDataDomain;
    types: Record<string, readonly { name: string; type: string }[]>;
    primaryType: string;
    message: Record<string, unknown>;
  }) => Promise<Hex>;
};

export function privySigner(walletId: string, address: string): AgentSigner {
  const ctx = authorizationContext();
  const account = createViemAccount(privy() as unknown as Parameters<typeof createViemAccount>[0], {
    walletId,
    address: getAddress(address),
    ...(ctx ? { authorizationContext: ctx } : {}),
  });
  return {
    address: getAddress(address),
    signMessage: (message) => account.signMessage({ message }),
    signTypedData: (args) => account.signTypedData(args as never),
  };
}
