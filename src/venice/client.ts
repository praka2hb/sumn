import { randomBytes } from "node:crypto";

import { getAddress, isAddress, type Hex } from "viem";

import { TRANSFER_WITH_AUTHORIZATION_TYPES, VENICE_PAY_TO, MAX_X402_PAYMENT_UNITS } from "../wallet/policy.js";
import type { AgentSigner } from "../wallet/signer.js";

/**
 * Venice over x402 (ported from LORA lib/venice-x402*.ts, with the same live-tested quirks):
 *  - every request carries a fresh SIWE identity header (X-Sign-In-With-X) signed by the agent wallet;
 *    usage is drawn from that wallet's prepaid Venice balance
 *  - balance: GET /x402/balance/{address}
 *  - top-up: POST /x402/top-up -> 402 challenge -> sign EIP-3009 USDC TransferWithAuthorization ->
 *    retry with X-402-Payment (base64 {x402Version, scheme:"exact", network:"base", payload})
 */

export const VENICE_API = () => process.env.VENICE_API_BASE || "https://api.venice.ai/api/v1";

type Fetch = typeof fetch;

function siweMessage(address: string, resourceUrl: string, issuedAt: Date, nonce: string): string {
  return [
    "api.venice.ai wants you to sign in with your Ethereum account:",
    getAddress(address),
    "",
    "Sign in to Venice AI",
    "",
    `URI: ${resourceUrl}`,
    "Version: 1",
    "Chain ID: 8453",
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt.toISOString()}`,
    `Expiration Time: ${new Date(issuedAt.getTime() + 5 * 60_000).toISOString()}`,
  ].join("\n");
}

export async function siweHeader(signer: AgentSigner, resourceUrl: string, now = new Date()): Promise<string> {
  const nonce = randomBytes(16).toString("base64url").replace(/[^a-zA-Z0-9]/g, "").slice(0, 16);
  const message = siweMessage(signer.address, resourceUrl, now, nonce);
  const signature = await signer.signMessage(message);
  return Buffer.from(JSON.stringify({ address: getAddress(signer.address), message, signature, timestamp: now.getTime(), chainId: 8453 }), "utf8").toString("base64");
}

const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" ? Number(v) : 0) || 0;
const dataOf = (p: unknown): Record<string, unknown> => {
  const root = p && typeof p === "object" ? (p as Record<string, unknown>) : {};
  return root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : root;
};

export function parseBalance(payload: unknown): number {
  const d = dataOf(payload);
  return num(d.balanceUsd ?? d.balance_usd ?? d.balance ?? d.usd ?? d.newBalance ?? d.new_balance);
}

export async function veniceBalance(signer: AgentSigner, fetchFn: Fetch = fetch): Promise<number> {
  const url = `${VENICE_API()}/x402/balance/${signer.address}`;
  const res = await fetchFn(url, { headers: { "X-Sign-In-With-X": await siweHeader(signer, url) } });
  if (!res.ok) throw new Error(`venice balance failed (${res.status})`);
  return parseBalance(await res.json());
}

type Requirement = { scheme?: string; network: string; asset: string; amount: string; payTo: string; maxTimeoutSeconds?: number; extra?: { name?: string; version?: string } };

export function pickBaseUsdcRequirement(body: unknown): Requirement | null {
  const root = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const list = (Array.isArray(root.accepts) ? root.accepts : Array.isArray(root.paymentRequirements) ? root.paymentRequirements : []) as Requirement[];
  return list.find((r) => r?.network === "eip155:8453" && typeof r.amount === "string" && isAddress(r.asset) && isAddress(r.payTo)) ?? null;
}

export type TopUp = { creditedUsd: number; balanceUsd: number; paymentId: string | null; paidUsd: number };

/**
 * Pays Venice via x402. Refuses before signing if the challenge asks for anything other than
 * USDC on Base to Venice's known payee, or more than $25 (the policy enforces the same).
 */
export async function veniceTopUp(signer: AgentSigner, fetchFn: Fetch = fetch, opts: { usdc: string; now?: number } ): Promise<TopUp> {
  const url = `${VENICE_API()}/x402/top-up`;
  const challenge = await fetchFn(url, { method: "POST" });
  if (challenge.status !== 402) {
    const body = await challenge.text().catch(() => "");
    throw new Error(`venice top-up: expected a 402 challenge, got ${challenge.status} ${body.slice(0, 200)}`);
  }
  const challengeBody = (await challenge.json().catch(() => ({}))) as Record<string, unknown>;
  const req = pickBaseUsdcRequirement(challengeBody);
  if (!req) throw new Error("venice top-up: no USDC-on-Base payment option in the challenge");
  if (getAddress(req.asset) !== getAddress(opts.usdc)) throw new Error(`venice top-up: unexpected asset ${req.asset}`);
  if (getAddress(req.payTo) !== getAddress(VENICE_PAY_TO)) throw new Error(`venice top-up: unexpected payee ${req.payTo}`);
  if (BigInt(req.amount) > BigInt(MAX_X402_PAYMENT_UNITS)) throw new Error(`venice top-up: amount ${req.amount} over the $25 cap`);

  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  const timeout = Number(req.maxTimeoutSeconds) > 0 ? Number(req.maxTimeoutSeconds) : 300;
  const authorization = {
    from: getAddress(signer.address),
    to: getAddress(req.payTo),
    value: req.amount,
    validAfter: String(now - 600),
    validBefore: String(now + timeout),
    nonce: `0x${randomBytes(32).toString("hex")}` as Hex,
  };
  const signature = await signer.signTypedData({
    domain: { name: req.extra?.name ?? "USD Coin", version: req.extra?.version ?? "2", chainId: 8453, verifyingContract: getAddress(req.asset) },
    types: TRANSFER_WITH_AUTHORIZATION_TYPES,
    primaryType: "TransferWithAuthorization",
    message: {
      from: authorization.from,
      to: authorization.to,
      value: BigInt(authorization.value),
      validAfter: BigInt(authorization.validAfter),
      validBefore: BigInt(authorization.validBefore),
      nonce: authorization.nonce,
    },
  });
  // Venice is strict: canonical x402 envelope, network name "base" (not CAIP-2), x402Version echoed.
  const payload = {
    x402Version: Number(challengeBody.x402Version) > 0 ? Number(challengeBody.x402Version) : 2,
    scheme: "exact",
    network: "base",
    payload: { signature, authorization },
  };
  const header = Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
  const settled = await fetchFn(url, { method: "POST", headers: { "X-402-Payment": header, "PAYMENT-SIGNATURE": header } });
  if (!settled.ok) {
    const body = await settled.text().catch(() => "");
    throw new Error(`venice top-up failed (${settled.status}) ${body.slice(0, 200)}`);
  }
  const d = dataOf(await settled.json().catch(() => ({})));
  const paymentId = d.paymentId ?? d.payment_id;
  return {
    creditedUsd: num(d.amountCredited ?? d.amount_credited),
    balanceUsd: num(d.newBalance ?? d.new_balance ?? d.balance),
    paymentId: typeof paymentId === "string" ? paymentId : null,
    paidUsd: Number(req.amount) / 1e6,
  };
}

/** Per-model token prices from Venice's public model list (USD per million tokens), cached for an hour. */
let priceCache: { at: number; prices: Record<string, { in: number; out: number }> } | null = null;
export async function veniceModelPrices(fetchFn: Fetch = fetch): Promise<Record<string, { in: number; out: number }>> {
  if (priceCache && Date.now() - priceCache.at < 3600_000) return priceCache.prices;
  const res = await fetchFn(`${VENICE_API()}/models`);
  const json = (await res.json().catch(() => ({}))) as { data?: { id: string; model_spec?: { pricing?: { input?: { usd?: number }; output?: { usd?: number } } } }[] };
  const prices = Object.fromEntries((json.data ?? []).map((m) => [m.id, { in: m.model_spec?.pricing?.input?.usd ?? 0, out: m.model_spec?.pricing?.output?.usd ?? 0 }]));
  priceCache = { at: Date.now(), prices };
  return prices;
}
