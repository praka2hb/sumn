import type { Agent } from "../agent/types.js";
import { USDC } from "../config/addresses.js";
import { erc20Balance } from "../chain/client.js";
import { expenses, kv, narrator, newId } from "../store/db.js";
import type { AgentSigner } from "../wallet/signer.js";
import { veniceBalance, veniceTopUp, type TopUp } from "./client.js";

/**
 * The agent pays for its own thinking. Before a wake, if its Venice balance is below the floor,
 * it tops up $5 via x402 from its own USDC (operating costs come first; this is what the reserve is for).
 * If it can't pay, it doesn't wake: no free inference.
 */

export type FundingStatus = "sufficient" | "topped_up" | "insufficient_funds" | "daily_cap" | "failed";
export type FundingResult = { status: FundingStatus; balanceBefore: number; balanceAfter: number; paidUsd: number; detail?: string };

export const FUNDING = {
  minBalanceUsd: () => Number(process.env.VENICE_MIN_BALANCE_USD) || 1,
  dailyCapUsd: () => Number(process.env.VENICE_DAILY_TOPUP_CAP_USD) || 15,
  topUpUsd: 5, // Venice's fixed x402 top-up
  bufferUsd: 0.1,
};

export type FundingDeps = {
  signer: AgentSigner;
  usdcBalance: (address: string) => Promise<number>; // whole USDC
  balance: (signer: AgentSigner) => Promise<number>;
  topUp: (signer: AgentSigner) => Promise<TopUp>;
  now: () => number;
};

export function liveFundingDeps(signer: AgentSigner): FundingDeps {
  return {
    signer,
    usdcBalance: async (a) => Number(await erc20Balance(USDC, a as `0x${string}`)) / 1e6,
    balance: (s) => veniceBalance(s),
    topUp: (s) => veniceTopUp(s, fetch, { usdc: USDC }),
    now: () => Date.now(),
  };
}

/** Say something public at most once per 6 hours per reason, so a broke agent doesn't spam its page. */
function sayOnce(agent: Agent, reason: string, line: string, now: number) {
  const key = `funding-note:${agent.id}:${reason}`;
  const last = kv.get<number>(key) ?? 0;
  if (now - last < 6 * 3600_000) return;
  kv.set(key, now);
  narrator.save({ id: newId("line"), agentId: agent.id, line, inCharacter: null, evidence: "observed", at: now });
}

export async function ensureVeniceCredits(agent: Agent, d: FundingDeps): Promise<FundingResult> {
  const now = d.now();
  let before = 0;
  try {
    before = await d.balance(d.signer);
  } catch {
    before = 0; // unreadable: assume empty and try to fund, rather than starve
  }
  if (before >= FUNDING.minBalanceUsd()) return { status: "sufficient", balanceBefore: before, balanceAfter: before, paidUsd: 0 };

  const spentToday = expenses.forAgent(agent.id, 200).filter((e) => now - e.at < 24 * 3600_000).reduce((s, e) => s + e.usd, 0);
  if (spentToday + FUNDING.topUpUsd > FUNDING.dailyCapUsd()) {
    sayOnce(agent, "cap", `Inference budget hit: already paid $${spentToday.toFixed(2)} for thinking in 24h (cap $${FUNDING.dailyCapUsd()}). Sleeping until it resets.`, now);
    return { status: "daily_cap", balanceBefore: before, balanceAfter: before, paidUsd: 0, detail: `spent ${spentToday} in 24h` };
  }

  const usdc = await d.usdcBalance(d.signer.address);
  const need = FUNDING.topUpUsd + FUNDING.bufferUsd;
  if (usdc < need) {
    sayOnce(agent, "broke", `Can't pay for thinking: needs $${need.toFixed(2)} USDC to buy inference credits, wallet holds $${usdc.toFixed(2)}. Asleep until fees arrive.`, now);
    return { status: "insufficient_funds", balanceBefore: before, balanceAfter: before, paidUsd: 0, detail: `wallet USDC ${usdc}` };
  }

  try {
    const t = await d.topUp(d.signer);
    const after = t.balanceUsd > 0 ? t.balanceUsd : await d.balance(d.signer).catch(() => before + t.paidUsd);
    expenses.save({ id: newId("exp"), agentId: agent.id, usd: t.paidUsd, purpose: "inference", provider: "venice", ref: t.paymentId, balanceAfterUsd: after, at: now });
    narrator.save({
      id: newId("line"),
      agentId: agent.id,
      line: `Paid $${t.paidUsd.toFixed(2)} USDC to Venice for its own inference (x402). Credit balance $${after.toFixed(2)}.`,
      inCharacter: null,
      evidence: "observed",
      at: now,
    });
    return { status: "topped_up", balanceBefore: before, balanceAfter: after, paidUsd: t.paidUsd };
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    sayOnce(agent, "failed", `Tried to buy inference credits and failed: ${detail.slice(0, 120)}`, now);
    return { status: "failed", balanceBefore: before, balanceAfter: before, paidUsd: 0, detail };
  }
}

/** Gate before any wake: on Venice, the agent must be able to pay. On other providers, always true. */
export async function canThink(agent: Agent, deps?: FundingDeps): Promise<{ ok: boolean; funding?: FundingResult }> {
  if (!usesVenice(agent)) return { ok: true };
  const { privySigner } = await import("../wallet/signer.js");
  const d = deps ?? liveFundingDeps(privySigner(agent.wallet!.walletId, agent.wallet!.address));
  const funding = await ensureVeniceCredits(agent, d);
  return { ok: funding.status === "sufficient" || funding.status === "topped_up", funding };
}

export function usesVenice(agent: Agent): boolean {
  return process.env.AGENT_PROVIDER === "venice" && !!agent.wallet;
}
