/**
 * Step 2: launch the agent's USDC-paired coin from the platform wallet.
 *   pnpm loop:launch --name "Loop Test" --symbol LOOPT          # simulate
 *   pnpm loop:launch --name "Loop Test" --symbol LOOPT --send   # launch on Base
 * Uses the agent wallet from step 1, or --agent 0x... to simulate without one.
 */
import { getAddress } from "viem";

import { publicClient } from "../../src/chain/client.js";
import { buildAgentLaunchParams, launchCall, parseLaunched } from "../../src/coin/launch.js";
import { platformAccount, platformWallet } from "../../src/wallet/platform.js";
import { arg, banner, load, need, save, SEND } from "./_state.js";

banner("Launch agent coin (paired with USDC)");
const state = load();
const agentWallet = getAddress(need(arg("agent") ?? state.agentAddress, "agent wallet (--agent or step 1)"));
const input = {
  name: arg("name", "Loop Test")!,
  symbol: arg("symbol", "LOOPT")!,
  metadataURI: arg("uri", "ipfs://placeholder")!,
  agentWallet,
  startFdvUsd: Number(arg("fdv", "10000")),
};
const p = buildAgentLaunchParams(input);
console.log({ ...p, startFdvUsd: p.startFdvUsd.toString(), startFdvStock: p.startFdvStock.toString(), rules: "all off" });

const account = platformAccount();
const sim = await publicClient.simulateContract({ ...launchCall(input), account });
const [poolId, coin, vault] = sim.result as [`0x${string}`, `0x${string}`, `0x${string}`];
console.log(`simulation ok: poolId ${poolId}\n  coin ${coin}\n  vault ${vault}`);

if (SEND) {
  const hash = await platformWallet().writeContract(sim.request);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  const launched = parseLaunched(receipt);
  save({ ...launched, launchTx: hash });
  console.log(`launched in ${hash}`, launched);
}
