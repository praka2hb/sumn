import { decodeEventLog, type Address, type Hex, type TransactionReceipt } from "viem";

import { AGENT_COIN, STOCKHOOKS, USDC } from "../config/addresses.js";
import { factoryAbi } from "../chain/abis/index.js";

export type AgentCoinInput = {
  name: string;
  symbol: string;
  metadataURI: string;
  agentWallet: Address;
  startFdvUsd?: number; // whole dollars, default $10K
};

const ZERO_RULES = {
  redeemOpenAfter: 0,
  diamond: false,
  minPayoutBps: 0,
  fullAfter: 0,
  shadowPeg: false,
  sensitivity: 0,
  maxShift: 0,
  bellMode: false,
  openFeeBps: 0,
  closedFeeBps: 0,
  bellBonusBps: 0,
  redDay: false,
  triggerBps: 0,
  boostBps: 0,
  shareholderPass: false,
  minShares: 0n,
  discountBps: 0,
  earnings: false,
  beatPayoutDays: 0,
  missBurnBps: 0,
  earningsRepeat: false,
} as const;

/**
 * Builds factory.launch() params for a USDC-paired agent coin.
 *
 * USDC has no price feed on the StockHooks oracle, so the factory trusts startFdvStock as given and
 * only bounds-checks startFdvUsd. We therefore ALWAYS derive startFdvStock from startFdvUsd here and
 * never accept it from a user: 1 USDC = 1 USD, 6 decimals.
 */
export function buildAgentLaunchParams(input: AgentCoinInput) {
  const fdv = input.startFdvUsd ?? AGENT_COIN.defaultStartFdvUsd;
  if (!Number.isInteger(fdv) || fdv < AGENT_COIN.minStartFdvUsd || fdv > AGENT_COIN.maxStartFdvUsd) {
    throw new Error(`startFdvUsd must be a whole number between ${AGENT_COIN.minStartFdvUsd} and ${AGENT_COIN.maxStartFdvUsd}`);
  }
  if (!/^[A-Z0-9]{2,10}$/.test(input.symbol)) throw new Error("symbol must be 2-10 capital letters or digits");
  if (!input.name.trim() || input.name.length > 40) throw new Error("name must be 1-40 characters");

  const startFdvUsd = BigInt(fdv) * 10n ** 18n;
  const startFdvStock = BigInt(fdv) * 10n ** 6n; // == startFdvUsd / 1e12
  return {
    name: input.name.trim(),
    symbol: input.symbol,
    metadataURI: input.metadataURI,
    stock: USDC,
    startFdvUsd,
    startFdvStock,
    rules: ZERO_RULES,
    devBuyStock: 0n,
    minDevBuyOut: 0n,
    agent: input.agentWallet,
    agentShareBps: AGENT_COIN.agentShareBps,
    noVaultShare: AGENT_COIN.noVaultShare,
  };
}

export const launchCall = (input: AgentCoinInput) => ({
  address: STOCKHOOKS.factory,
  abi: factoryAbi,
  functionName: "launch" as const,
  args: [buildAgentLaunchParams(input)] as const,
});

export type LaunchedCoin = { poolId: Hex; coin: Address; vault: Address; launchTx: Hex };

export function parseLaunched(receipt: TransactionReceipt): Omit<LaunchedCoin, "launchTx"> {
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== STOCKHOOKS.factory.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: factoryAbi, data: log.data, topics: log.topics });
      if (ev.eventName === "Launched") {
        const a = ev.args as unknown as { poolId: Hex; meme: Address; vault: Address };
        return { poolId: a.poolId, coin: a.meme, vault: a.vault };
      }
    } catch {
      // not a factory event we know
    }
  }
  throw new Error("Launched event not found in receipt");
}
