/**
 * Step 1: create the agent's Privy policy + server wallet.
 *   pnpm loop:wallet                    # prints the policy it would create
 *   pnpm loop:wallet --send --id test-1 # creates them (no on-chain transaction, no money moves)
 */
import { buildAgentPolicyRules } from "../../src/wallet/policy.js";
import { createAgentWallet } from "../../src/wallet/privy.js";
import { arg, banner, save, SEND } from "./_state.js";

banner("Create agent wallet");
const agentId = arg("id", `loop-${new Date().toISOString().slice(0, 10)}`)!;
const rules = buildAgentPolicyRules();
console.log(`agent id: ${agentId}`);
console.log(`policy rules (${rules.length}, default deny):`);
for (const r of rules) console.log(`  - ${r.name}`);

if (SEND) {
  const w = await createAgentWallet(agentId);
  save({ agentId, walletId: w.walletId, agentAddress: w.address, policyId: w.policyId });
  console.log(`\nwallet ${w.address} (id ${w.walletId}), policy ${w.policyId}`);
  console.log("Send it ~$0.10 of ETH on Base for gas before step 5.");
}
