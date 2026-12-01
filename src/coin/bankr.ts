import {
  createLaunchClient,
  pipsToPercent,
  type LaunchClient,
  type LaunchInput,
  type LaunchPlan,
  type PadChanges,
  type ReadClient,
  type RegisterPadInput,
  type UnsignedTx,
  type VolumeSplit,
} from "@bankr/launch-sdk";
import { createWalletClient, http, type Address, type Hex, type WalletClient } from "viem";
import { base } from "viem/chains";

import { AGENT_COIN, BANKR_COIN } from "../config/addresses.js";

/**
 * Agent coins on Bankr's launch contracts (Uniswap v4 hook), from our own launchpad.
 *
 * Every agent coin: paired with USDC, a flat 1.5% fee on buys and sells, no creator vesting (the whole supply goes to
 * the pool), no auto-LP / buyback / creator-side holder share, and the agent's own wallet as the only fee recipient.
 * The split per trade is then fixed by the contracts:
 *
 *   agent wallet 1.00% · platform (our launchpad payee) 0.35% · Bankr 0.075% · the coin's holders 0.075%
 *
 * planAgentLaunch() checks that split before anything is signed, so a launchpad or SDK change can't silently send an
 * agent less. Bankr's contracts hold each party's fees until claimed; anyone may pay the gas to push an account its
 * fees, and the money only ever goes to that account, so the platform claims for agents and the agent wallet's Privy
 * policy needs no new rule.
 */

export type BankrClient = LaunchClient<"base">;

export function bankrClient(opts: { publicClient?: ReadClient; walletClient?: WalletClient; rpcUrl?: string; fork?: boolean } = {}): BankrClient {
  return createLaunchClient({
    chain: "base",
    publicClient: opts.publicClient,
    walletClient: opts.walletClient,
    rpcUrl: opts.rpcUrl,
    fork: opts.fork,
    // Bankr's index picks launches up either way; registering just makes them show sooner (mainnet only).
    api: opts.fork ? false : {},
  });
}

export function walletFor(account: WalletClient["account"], rpcUrl: string): WalletClient {
  return createWalletClient({ account, chain: base, transport: http(rpcUrl) });
}

// ---------- launchpad ----------

/** The platform payee's share of what's left after Bankr's cut, in WAD: 0.35 / 1.35 of the post-Bankr fee. */
export function platformShareWad(): bigint {
  const afterBankr = BigInt(BANKR_COIN.feePips - BANKR_COIN.bankrPips);
  return (BigInt(BANKR_COIN.platformPips) * 10n ** 18n) / afterBankr;
}

/** One-time registration (pays the registry's bond, 0.01 ETH on Base). Open pad: launches need no signature. */
export function padRegistration(operator: Address, payout: Address, metadataUri = ""): RegisterPadInput {
  return { operator, payees: [{ address: payout, shareWad: platformShareWad() }], metadataUri };
}

/**
 * Locks the pad to agent-coin terms, so any launch on it (ours or a stranger's: the pad is open) gets the same deal.
 * Ranges are min = max = default.
 */
export function padTerms(): PadChanges {
  const fixed = (v: number) => ({ min: v, max: v, default: v });
  return {
    knobs: {
      steadyPips: fixed(BANKR_COIN.feePips),
      startPips: fixed(BANKR_COIN.feePips), // no snipe premium: the opening fee is the trading fee
      decaySecs: fixed(0),
      holdersBps: fixed(0),
      autoLpBps: fixed(0),
      buybackBps: fixed(0),
      vestBps: fixed(0),
      referrerBps: fixed(0),
    },
  };
}

// ---------- launch ----------

export type AgentCoinLaunch = {
  name: string;
  symbol: string;
  metadataUri: string;
  agentWallet: Address;
  launcher: Address;
  launchpadId: bigint;
  startFdvUsd?: number; // whole dollars, default $10K
  devBuyUsdc?: number; // optional first buy by the launcher, whole cents not needed: dollars
};

export function agentLaunchInput(a: AgentCoinLaunch): LaunchInput<"base"> {
  const fdv = a.startFdvUsd ?? AGENT_COIN.defaultStartFdvUsd;
  if (!Number.isInteger(fdv) || fdv < AGENT_COIN.minStartFdvUsd || fdv > AGENT_COIN.maxStartFdvUsd) {
    throw new Error(`startFdvUsd must be a whole number between ${AGENT_COIN.minStartFdvUsd} and ${AGENT_COIN.maxStartFdvUsd}`);
  }
  if (!/^[A-Z0-9]{2,10}$/.test(a.symbol)) throw new Error("symbol must be 2-10 capital letters or digits");
  if (!a.name.trim() || a.name.length > 40) throw new Error("name must be 1-40 characters");
  if (a.launchpadId === 0n) throw new Error("launchpad 0 is Bankr's own; pass ours (BANKR_LAUNCHPAD_ID)");
  const flat = { startPips: BANKR_COIN.feePips, steadyPips: BANKR_COIN.feePips, decaySecs: 0 };
  return {
    name: a.name.trim(),
    symbol: a.symbol,
    metadataUri: a.metadataUri,
    launcher: a.launcher,
    launchpadId: a.launchpadId,
    quote: "USDC",
    startFdv: BigInt(fdv) * 10n ** 6n, // USDC base units
    schedule: flat,
    feeRecipient: a.agentWallet,
    holderShareBps: 0,
    autoLpBps: 0,
    buybackBps: 0,
    referrerBps: 0,
    vesting: { bps: 0 },
    ...(a.devBuyUsdc ? { devBuy: { amount: BigInt(Math.round(a.devBuyUsdc * 1e6)) } } : {}),
  };
}

/** Throws unless the plan pays the agent exactly what we promise (±1 pip of rounding). */
export function checkSplit(split: VolumeSplit, agentWallet: Address, platformPayout: Address): void {
  const near = (got: number, want: number, what: string) => {
    if (Math.abs(got - want) > 1) throw new Error(`launch would pay ${what} ${pipsToPercent(got)}% of volume, expected ${pipsToPercent(want)}%`);
  };
  near(split.feePips, BANKR_COIN.feePips, "a total fee of");
  near(split.creatorPips, BANKR_COIN.agentPips, "the agent");
  near(split.autoLpPips + split.buybackPips + split.creatorHoldersPips + split.referrerPips, 0, "auto-LP/buyback/holders/referrer");
  const platform = split.payees.find((p) => p.address.toLowerCase() === platformPayout.toLowerCase());
  near(platform?.pips ?? 0, BANKR_COIN.platformPips, "the platform");
  if (split.payees.length !== 1) throw new Error(`launchpad has ${split.payees.length} payees; expected only the platform`);
  void agentWallet;
}

export async function planAgentLaunch(client: BankrClient, a: AgentCoinLaunch, platformPayout: Address): Promise<LaunchPlan<"base">> {
  const plan = await client.plan(agentLaunchInput(a));
  checkSplit(plan.volumeSplit, a.agentWallet, platformPayout);
  const recipients = plan.params.feeRecipients;
  if (recipients.length !== 1 || recipients[0].recipient.toLowerCase() !== a.agentWallet.toLowerCase()) {
    throw new Error("launch must name the agent wallet as its only fee recipient");
  }
  return plan;
}

export function describeSplit(s: VolumeSplit): string {
  const p = (n: number) => `${pipsToPercent(n)}%`;
  return [
    `fee ${p(s.feePips)} of each trade:`,
    `  agent wallet ${p(s.creatorPips)}`,
    ...s.payees.map((x) => `  payee ${x.address} ${p(x.pips)}`),
    `  Bankr ${p(s.bankrPips)}, holders ${p(s.holdersBnkrPips + s.creatorHoldersPips)}`,
    `  auto-LP ${p(s.autoLpPips)}, buyback ${p(s.buybackPips)}`,
  ].join("\n");
}

// ---------- fees ----------

/** What the agent can claim on one coin, in USDC base units (plus any of the coin itself). */
export async function agentFees(client: BankrClient, token: Address, agentWallet: Address) {
  const f = await client.fees.get(token, agentWallet);
  return { usdc: f.claimableQuote, coin: f.claimableToken };
}

/**
 * Claim transactions for the agent. With `sender` (the platform), it pushes the agent its fees: Bankr's ledger pays
 * only the agent. Uses Bankr's account index, so mainnet only; on a fork, the agent sends buildClaim itself.
 */
export async function agentClaimTxs(client: BankrClient, agentWallet: Address, sender?: Address): Promise<UnsignedTx[]> {
  const { txs } = await client.fees.buildClaimAll(agentWallet, sender ? { sender } : {});
  return [...txs];
}

/** Anything that can wait for a receipt (any viem public client, including Base's OP-stack-typed one). */
type ReceiptWaiter = { waitForTransactionReceipt(args: { hash: Hex }): Promise<{ status: string }> };

export async function sendTx(wallet: WalletClient, publicClient: ReceiptWaiter, tx: UnsignedTx): Promise<Hex> {
  const hash = await wallet.sendTransaction({ account: wallet.account!, chain: base, to: tx.to, data: tx.data, value: tx.value, gas: tx.gas });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`transaction ${hash} reverted`);
  return hash;
}
