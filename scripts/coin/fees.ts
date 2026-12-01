/**
 * An agent's coin fees on Bankr's ledger.
 *   pnpm coin:fees SNIPE          # claimable USDC for the agent
 *   pnpm coin:fees SNIPE --send   # the platform pays the gas to push them to the agent's wallet (paid only to the agent)
 */
import { formatUnits, getAddress, type Address } from "viem";

import { erc20Balance, publicClient } from "../../src/chain/client.js";
import { agentClaimTxs, agentFees, sendTx } from "../../src/coin/bankr.js";
import { USDC } from "../../src/config/addresses.js";
import { agents } from "../../src/store/db.js";
import { banner, platform, run, SEND } from "./_bankr.js";

await run(async () => {
  const key = process.argv[2];
  const a = agents.all().find((x) => x.id === key || x.ticker === key?.toUpperCase());
  if (!a?.coin || !a.wallet) throw new Error("usage: pnpm coin:fees <ticker> [--send] (the agent needs a wallet and a launched coin)");
  banner(`fees ${a.ticker}`);
  const { account, wallet, client } = platform();
  const agent = getAddress(a.wallet.address as Address);
  const owed = await agentFees(client, a.coin.token as Address, agent);
  console.log(`claimable on ${a.coin.token}: $${formatUnits(owed.usdc, 6)} USDC${owed.coin ? ` + ${owed.coin} coin` : ""}`);
  if (!SEND || owed.usdc === 0n) return;

  const before = await erc20Balance(USDC, agent);
  for (const tx of await agentClaimTxs(client, agent, account.address)) await sendTx(wallet, publicClient, tx);
  console.log(`agent wallet received $${formatUnits((await erc20Balance(USDC, agent)) - before, 6)} USDC`);
});
