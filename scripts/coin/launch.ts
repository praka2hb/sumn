/**
 * Launch an agent's coin on our Bankr launchpad, paired with USDC, fees to the agent's own wallet.
 *   pnpm coin:launch SNIPE                      # plan + check the fee split (no tx)
 *   pnpm coin:launch SNIPE --fdv 10000 --send   # launch on Base from the platform key
 *   pnpm coin:launch SNIPE --buy 5 --send       # ...with a $5 USDC first buy by the platform
 * The agent needs a wallet first (pnpm agent:wallet SNIPE --create), or pass --agent 0x... to plan only.
 */
import { getAddress, type Address } from "viem";

import { describeSplit, agentLaunchInput, planAgentLaunch } from "../../src/coin/bankr.js";
import { agents } from "../../src/store/db.js";
import { arg, banner, launchpadId, platform, run, SEND } from "./_bankr.js";

await run(async () => {
  const key = process.argv[2];
  const a = agents.all().find((x) => x.id === key || x.ticker === key?.toUpperCase());
  if (!a) throw new Error("usage: pnpm coin:launch <ticker> [--fdv 10000] [--buy 5] [--send]");
  banner(`launch ${a.ticker}`);
  if (a.coin) throw new Error(`${a.ticker} already has a coin: ${a.coin.token}`);

  const override = arg("agent");
  const agentWallet = getAddress((override ?? a.wallet?.address ?? "") as Address);
  if (!a.wallet && !override) throw new Error(`${a.ticker} has no wallet; run pnpm agent:wallet ${a.ticker} --create`);
  if (SEND && override) throw new Error("--agent is for planning only; launch to the agent's own wallet");

  const { account, payout, client } = platform();
  const input = {
    name: arg("name") ?? a.name,
    symbol: arg("symbol") ?? a.ticker,
    metadataUri: arg("uri") ?? "",
    agentWallet,
    launcher: account.address,
    launchpadId: launchpadId(),
    startFdvUsd: Number(arg("fdv") ?? 10_000),
    devBuyUsdc: arg("buy") ? Number(arg("buy")) : undefined,
  };
  const plan = await planAgentLaunch(client, input, payout);
  console.log(`${input.name} (${input.symbol}) → token ${plan.predictedToken}, fees to ${agentWallet}`);
  console.log(describeSplit(plan.volumeSplit));
  console.log(`start FDV $${input.startFdvUsd.toLocaleString()} in USDC; gas estimate ${plan.gasEstimate ?? "n/a"}`);
  if (!SEND) return;

  const r = await client.launch(agentLaunchInput(input));
  a.coin = { provider: "bankr", token: r.token, poolId: r.poolId, launchpadId: String(r.launchpadId), txHash: r.txHash, launchedAt: Date.now() };
  agents.save(a);
  console.log(`launched ${r.token} in ${r.txHash}`);
});
