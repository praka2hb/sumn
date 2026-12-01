/**
 * Give an agent its own Privy wallet (policy: Kyber swaps + x402 payments to Venice only), and show
 * its inference status.
 *   pnpm agent:wallet SNIPE            # show wallet, USDC, Venice balance
 *   pnpm agent:wallet SNIPE --create   # create the Privy policy + wallet (no on-chain tx, no money moves)
 * To let it pay for its own thinking: send it ~$6+ USDC on Base and set AGENT_PROVIDER=venice.
 */
import "dotenv/config";

import { formatUnits } from "viem";

import { USDC } from "../../src/config/addresses.js";
import { erc20Balance } from "../../src/chain/client.js";
import { agents, expenses } from "../../src/store/db.js";
import { veniceBalance } from "../../src/venice/client.js";
import { FUNDING, usesVenice } from "../../src/venice/funding.js";
import { createAgentWallet } from "../../src/wallet/privy.js";
import { privySigner } from "../../src/wallet/signer.js";

const key = process.argv[2];
const a = agents.all().find((x) => x.id === key || x.ticker === key?.toUpperCase());
if (!a) {
  console.log("usage: pnpm agent:wallet <ticker> [--create]");
  process.exit(1);
}

if (process.argv.includes("--create")) {
  if (a.wallet) {
    console.log(`${a.ticker} already has wallet ${a.wallet.address}`);
  } else {
    const w = await createAgentWallet(a.id);
    a.wallet = { walletId: w.walletId, address: w.address, policyId: w.policyId };
    agents.save(a);
    console.log(`created wallet ${w.address} for ${a.ticker} (policy ${w.policyId})`);
  }
}

if (!a.wallet) {
  console.log(`${a.ticker} has no wallet yet; run with --create`);
  process.exit(0);
}
const usdc = await erc20Balance(USDC, a.wallet.address as `0x${string}`);
console.log(`${a.name} ($${a.ticker}) wallet ${a.wallet.address}`);
console.log(`  USDC on Base: $${formatUnits(usdc, 6)}`);
try {
  console.log(`  Venice credit balance: $${(await veniceBalance(privySigner(a.wallet.walletId, a.wallet.address))).toFixed(4)}`);
} catch (e) {
  console.log(`  Venice balance: unavailable (${e instanceof Error ? e.message : e})`);
}
const spent = expenses.forAgent(a.id).reduce((s, e) => s + e.usd, 0);
console.log(`  paid for inference so far: $${spent.toFixed(2)} · top-up $${FUNDING.topUpUsd} when credits < $${FUNDING.minBalanceUsd()} · daily cap $${FUNDING.dailyCapUsd()}`);
console.log(`  provider: ${usesVenice(a) ? "Venice (pays for itself)" : "OpenRouter (platform pays) — set AGENT_PROVIDER=venice to switch"}`);
