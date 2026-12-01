import "dotenv/config";

import { isLaunchSdkError } from "@bankr/launch-sdk";
import { getAddress, type Address } from "viem";

import { publicClient, rpcUrl } from "../../src/chain/client.js";
import { bankrClient, walletFor } from "../../src/coin/bankr.js";
import { BANKR_COIN } from "../../src/config/addresses.js";
import { platformAccount } from "../../src/wallet/platform.js";

export const SEND = process.argv.includes("--send");

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export function banner(title: string) {
  console.log(`\n== ${title} ${SEND ? "(SENDING ON BASE MAINNET)" : "(dry run; add --send to broadcast)"} ==`);
}

/** The platform key signs launchpad changes, launches and fee pushes. Where launchpad payouts go: PLATFORM_PAYOUT_ADDRESS or the platform itself. */
export function platform() {
  const account = platformAccount();
  const payout = getAddress((process.env.PLATFORM_PAYOUT_ADDRESS?.trim() || account.address) as Address);
  const wallet = walletFor(account, rpcUrl());
  return { account, payout, wallet, client: bankrClient({ publicClient, walletClient: wallet, rpcUrl: rpcUrl() }) };
}

export function launchpadId(): bigint {
  const id = BANKR_COIN.launchpadId();
  if (!id) throw new Error("BANKR_LAUNCHPAD_ID is not set; register the launchpad first (pnpm coin:pad register --send)");
  return id;
}

/** Prints SDK refusals by code instead of a stack trace. */
export async function run(main: () => Promise<void>) {
  try {
    await main();
  } catch (e) {
    if (isLaunchSdkError(e)) {
      console.error(`${e.code}: ${e.message}${e.detail ? ` (${e.detail})` : ""}`);
    } else {
      console.error(e instanceof Error ? e.message : e);
    }
    process.exitCode = 1;
  }
}
