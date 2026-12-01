/**
 * End-to-end test of agent coins on Bankr's launch contracts, against a local anvil fork of Base (no real money):
 * register our launchpad, lock its terms, launch a USDC-paired agent coin with a first buy, check the fee split,
 * then claim the agent's and the platform's fees.
 *
 *   anvil --fork-url $BASE_RPC_URL --port 8545        # in another terminal
 *   pnpm dev:bankr-fork
 */
import "dotenv/config";

import { ERC20_DEV_BUY_SLOTS, pipsToPercent } from "@bankr/launch-sdk";
import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  encodeAbiParameters,
  erc20Abi,
  formatEther,
  formatUnits,
  http,
  keccak256,
  numberToHex,
  type Address,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";

import { BANKR_COIN, USDC } from "../../src/config/addresses.js";
import { agentFees, agentLaunchInput, bankrClient, describeSplit, padRegistration, padTerms, planAgentLaunch, sendTx } from "../../src/coin/bankr.js";

const RPC = process.env.FORK_RPC_URL ?? "http://127.0.0.1:8545";
// anvil's first default account: a well-known test key, only ever funded on the local fork
const platform = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const agent = "0x000000000000000000000000000000000000a9e7" as Address;
const usd = (v: bigint) => `$${formatUnits(v, 6)}`;

const publicClient = createPublicClient({ chain: base, transport: http(RPC) });
const testClient = createTestClient({ chain: base, mode: "anvil", transport: http(RPC) });
const wallet = createWalletClient({ account: platform, chain: base, transport: http(RPC) });
const client = bankrClient({ publicClient, walletClient: wallet, fork: true });
const usdcOf = (a: Address) => publicClient.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [a] });

async function giveUsdc(to: Address, amount: bigint) {
  const slots = ERC20_DEV_BUY_SLOTS.base[USDC.toLowerCase() as Address];
  if (!slots || slots.balances === null) throw new Error("no USDC balance slot");
  const slot = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [to, BigInt(slots.balances)]));
  await testClient.setStorageAt({ address: USDC, index: slot, value: numberToHex(amount, { size: 32 }) });
}

console.log(`fork block ${await publicClient.getBlockNumber()}`);
const status = await client.status();
console.log(`factory paused ${status.paused}, gated ${status.gated}`);
if (status.paused || status.gated) throw new Error("a launchpad can't launch on Base right now");

// 1. register the launchpad (bond paid on the fork only)
const { launchpads, settings } = client.contracts();
const reg = await launchpads.register(padRegistration(platform.address, platform.address));
console.log(`registration bond ${formatEther(reg.value)} ETH`);
const regHash = await sendTx(wallet, publicClient, reg);
const launchpadId = launchpads.launchpadIdFromReceipt(await publicClient.getTransactionReceipt({ hash: regHash }));
console.log(`launchpad ${launchpadId} registered`);

// 2. lock its terms to agent-coin terms
await sendTx(wallet, publicClient, await launchpads.configure(launchpadId, padTerms()));
const pad = await settings.pad(launchpadId);
console.log(`pad fee ${pipsToPercent(pad.atLaunch.knobs.steadyPips.default)}% (fixed)`);

// 3. plan + launch an agent coin with a $50 first buy from the platform
await giveUsdc(platform.address, 100_000_000n);
const input = { name: "Fork Test Agent", symbol: "FORKT", metadataUri: "ipfs://fork-test", agentWallet: agent, launcher: platform.address, launchpadId, devBuyUsdc: 50 };
const plan = await planAgentLaunch(client, input, platform.address);
console.log(describeSplit(plan.volumeSplit));
const result = await client.launch(agentLaunchInput(input));
console.log(`launched ${result.token} in ${result.txHash} (quote ${result.quote}, pad ${result.launchpadId})`);
console.log(`fee recipients: ${result.feeRecipients.map((r) => `${r.recipient} ${r.shareBps / 100}%`).join(", ")}`);

// 4. fees from the first buy
const owed = await agentFees(client, result.token, agent);
const expected = (50_000_000n * BigInt(BANKR_COIN.agentPips)) / 1_000_000n;
console.log(`agent claimable ${usd(owed.usdc)} USDC (+${owed.coin} coin); 1.0% of $50 = ${usd(expected)}`);

// 5. the agent claims (impersonated on the fork; on mainnet the platform pushes via buildClaimAll)
await testClient.impersonateAccount({ address: agent });
await testClient.setBalance({ address: agent, value: 10n ** 17n });
const agentWallet = createWalletClient({ account: agent, chain: base, transport: http(RPC) });
const before = await usdcOf(agent);
for (const tx of await client.fees.buildClaim(result.token, agent)) await sendTx(agentWallet, publicClient, tx);
const got = (await usdcOf(agent)) - before;
console.log(`agent received ${usd(got)} USDC`);

// 6. the platform's payee share
const pf = await client.fees.get(result.token, platform.address);
const pBefore = await usdcOf(platform.address);
for (const tx of await client.fees.buildClaim(result.token, platform.address)) await sendTx(wallet, publicClient, tx);
console.log(`platform claimable ${usd(pf.claimableQuote)}, received ${usd((await usdcOf(platform.address)) - pBefore)}`);

const ok = got > 0n && got >= (expected * 99n) / 100n && got <= (expected * 101n) / 100n;
console.log(ok ? "\nPASS: agent coin launched on Bankr, agent got ~1.0% of the trade" : "\nFAIL: agent fee off");
process.exit(ok ? 0 : 1);
