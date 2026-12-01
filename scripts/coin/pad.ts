/**
 * Our launchpad on Bankr's launch contracts. Run once per chain.
 *   pnpm coin:pad check                # can a launchpad launch on Base now; platform balance
 *   pnpm coin:pad register --send      # pays the 0.01 ETH bond; prints BANKR_LAUNCHPAD_ID for .env
 *   pnpm coin:pad configure --send     # locks agent-coin terms (1.5% flat, no vesting/auto-LP/holder share)
 *   pnpm coin:pad show                 # the pad's live terms
 * Without --send, each step builds and simulates its transaction only.
 */
import { pipsToPercent, type UnsignedTx } from "@bankr/launch-sdk";
import { formatEther } from "viem";

import { publicClient } from "../../src/chain/client.js";
import { padRegistration, padTerms, platformShareWad, sendTx } from "../../src/coin/bankr.js";
import { arg, banner, launchpadId, platform, run, SEND } from "./_bankr.js";

const step = process.argv[2] ?? "check";

async function simulateOrSend(tx: UnsignedTx, wallet: ReturnType<typeof platform>["wallet"]) {
  await publicClient.call({ account: tx.from, to: tx.to, data: tx.data, value: tx.value });
  console.log(`simulation ok: to ${tx.to}, value ${formatEther(tx.value)} ETH`);
  if (!SEND) return null;
  const hash = await sendTx(wallet, publicClient, tx);
  console.log(`sent ${hash}`);
  return hash;
}

await run(async () => {
  const { account, payout, wallet, client } = platform();
  const { launchpads, settings } = client.contracts();
  banner(`launchpad ${step}`);

  if (step === "check") {
    const { paused, gated } = await client.status();
    console.log(`platform ${account.address}: ${formatEther(await publicClient.getBalance({ address: account.address }))} ETH`);
    console.log(`payout to ${payout} (${Number((platformShareWad() * 10000n) / 10n ** 18n) / 100}% of fees after Bankr's cut)`);
    console.log(`a launchpad can launch on Base now: ${!paused && !gated}`);
    return;
  }

  if (step === "register") {
    if (process.env.BANKR_LAUNCHPAD_ID) throw new Error(`BANKR_LAUNCHPAD_ID=${process.env.BANKR_LAUNCHPAD_ID} is already set; each register pays a new bond`);
    const tx = await launchpads.register(padRegistration(account.address, payout, arg("uri") ?? ""));
    console.log(`registration bond: ${formatEther(tx.value)} ETH (not refunded)`);
    const hash = await simulateOrSend(tx, wallet);
    if (hash) {
      const id = launchpads.launchpadIdFromReceipt(await publicClient.getTransactionReceipt({ hash }));
      console.log(`registered. Add to .env: BANKR_LAUNCHPAD_ID=${id}`);
    }
    return;
  }

  if (step === "configure") {
    await simulateOrSend(await launchpads.configure(launchpadId(), padTerms()), wallet);
    return;
  }

  if (step === "show") {
    const id = launchpadId();
    const pad = await settings.pad(id);
    const k = pad.atLaunch.knobs;
    const r = (x: { min: bigint; max: bigint; default: bigint }, f: (n: number) => string = pipsToPercent) =>
      `${f(Number(x.min))}–${f(Number(x.max))} (default ${f(Number(x.default))})`;
    console.log(`launchpad ${id}, operator ${pad.operator}`);
    console.log(`fee % ${r(k.steadyPips)}; vesting bps ${r(k.vestBps, String)}; auto-LP bps ${r(k.autoLpBps, String)}; holders bps ${r(k.holdersBps, String)}`);
    return;
  }

  throw new Error(`unknown step "${step}": check | register | configure | show`);
});
