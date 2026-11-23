import "dotenv/config";
import { PrivyClient, type AuthorizationContext } from "@privy-io/node";
import { getAddress, type Address, type Hex } from "viem";

import { CHAIN_ID } from "../config/addresses.js";
import { publicClient } from "../chain/client.js";
import { buildAgentPolicyRules } from "./policy.js";

let client: PrivyClient | null = null;

export function privy(): PrivyClient {
  if (!client) {
    const appId = process.env.PRIVY_APP_ID;
    const appSecret = process.env.PRIVY_APP_SECRET;
    if (!appId || !appSecret) throw new Error("PRIVY_APP_ID and PRIVY_APP_SECRET are required");
    client = new PrivyClient({ appId, appSecret });
  }
  return client;
}

export function authorizationContext(): AuthorizationContext | undefined {
  const key = process.env.PRIVY_AUTHORIZATION_PRIVATE_KEY?.trim();
  return key ? { authorization_private_keys: [key] } : undefined;
}

export type AgentWallet = { agentId: string; walletId: string; address: Address; policyId: string };

/** Creates the agent's policy and wallet. Idempotent per agentId (Privy idempotency keys). */
export async function createAgentWallet(agentId: string): Promise<AgentWallet> {
  const ownerId = process.env.PRIVY_WALLET_OWNER_ID?.trim() || undefined;
  const policy = await privy()
    .policies()
    .create({
      name: `Stock agent ${agentId}`,
      version: "1.0",
      chain_type: "ethereum",
      rules: buildAgentPolicyRules() as never,
      owner_id: ownerId,
      idempotency_key: `stock-agent-policy:${agentId}`,
    } as never);
  const wallet = await privy()
    .wallets()
    .create({
      chain_type: "ethereum",
      owner_id: ownerId,
      policy_ids: [policy.id],
      idempotency_key: `stock-agent-wallet:${agentId}`,
    } as never);
  return { agentId, walletId: wallet.id, address: getAddress(wallet.address), policyId: policy.id };
}

function extractHash(data: unknown): Hex | null {
  if (!data || typeof data !== "object") return null;
  const o = data as Record<string, unknown>;
  const h = o.hash ?? o.transaction_hash ?? o.tx_hash ?? o.transactionHash;
  return typeof h === "string" && h.startsWith("0x") ? (h as Hex) : null;
}

/** Sends a transaction from an agent wallet. The wallet's policy decides whether Privy signs it. */
export async function sendFromAgent(params: {
  walletId: string;
  to: Address;
  data: Hex;
  idempotencyKey: string;
}): Promise<Hex> {
  const ctx = authorizationContext();
  const res = await privy()
    .wallets()
    .ethereum()
    .sendTransaction(params.walletId, {
      caip2: `eip155:${CHAIN_ID}`,
      params: { transaction: { chain_id: CHAIN_ID, to: params.to, data: params.data, value: "0x0" } },
      idempotency_key: params.idempotencyKey,
      ...(ctx ? { authorization_context: ctx } : {}),
    } as never);
  const hash = extractHash(res);
  if (!hash) throw new Error("Privy sendTransaction returned no hash");
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}
