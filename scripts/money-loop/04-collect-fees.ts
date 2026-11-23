/**
 * Step 4: collect the pool's fees. The agent's share (1.0% of volume) lands in its wallet as USDC.
 *   pnpm loop:collect          # show pending + simulate
 *   pnpm loop:collect --send   # collect on Base
 */
import { formatUnits, getAddress } from "viem";

import { USDC } from "../../src/config/addresses.js";
import { erc20Balance, publicClient } from "../../src/chain/client.js";
import { collectCall, pendingFees } from "../../src/coin/fees.js";
import { platformAccount, platformWallet } from "../../src/wallet/platform.js";
import { banner, load, need, SEND } from "./_state.js";

banner("Collect fees");
const s = load();
const poolId = need(s.poolId, "poolId");
const agent = getAddress(need(s.agentAddress, "agent wallet"));
const usd = (v: bigint) => `$${formatUnits(v, 6)}`;

const p = await pendingFees(poolId);
const before = await erc20Balance(USDC, agent);
console.log(`pending: agent ${usd(p.agent)} · basket ${usd(p.basket)} · vault ${usd(p.vault)}`);
console.log(`agent wallet USDC before: ${usd(before)}`);

const account = platformAccount();
await publicClient.simulateContract({ ...collectCall(poolId), account });
console.log("simulation ok");
if (SEND) {
  const hash = await platformWallet().writeContract({ ...collectCall(poolId), account });
  await publicClient.waitForTransactionReceipt({ hash });
  const after = await erc20Balance(USDC, agent);
  console.log(`collected in ${hash}; agent received ${usd(after - before)} (pending was ${usd(p.agent)})`);
  if (after - before !== p.agent) console.log("WARNING: received != pending agent share; check fees accrued between reads");
}
