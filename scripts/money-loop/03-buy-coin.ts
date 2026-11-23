/**
 * Step 3: buy a little of the agent coin with USDC from the platform wallet, so the pool earns a fee.
 *   pnpm loop:buy --usd 5          # simulate
 *   pnpm loop:buy --usd 5 --send   # buy on Base
 */
import { erc20Abi, parseUnits } from "viem";

import { STOCKHOOKS, USDC } from "../../src/config/addresses.js";
import { erc20Allowance, publicClient } from "../../src/chain/client.js";
import { buyCoinCall, poolKeyOf } from "../../src/coin/fees.js";
import { platformAccount, platformWallet } from "../../src/wallet/platform.js";
import { arg, banner, load, need, SEND } from "./_state.js";

banner("Buy agent coin");
const { poolId } = load();
const id = need(poolId, "poolId");
const usdcIn = parseUnits(arg("usd", "5")!, 6);
if (usdcIn > parseUnits("25", 6)) throw new Error("test buys are capped at $25");

const account = platformAccount();
const key = await poolKeyOf(id);
const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
const allowance = await erc20Allowance(USDC, account.address, STOCKHOOKS.router);
console.log(`pool key`, key, `\nplatform USDC allowance to router: ${allowance}`);

if (allowance < usdcIn) {
  if (!SEND) {
    console.log("needs a USDC approval to the StockHooks router first (sent with --send); skipping swap simulation");
    process.exit(0);
  }
  const h = await platformWallet().writeContract({ address: USDC, abi: erc20Abi, functionName: "approve", args: [STOCKHOOKS.router, usdcIn * 10n] });
  await publicClient.waitForTransactionReceipt({ hash: h });
  console.log(`approved router: ${h}`);
}

const sim = await publicClient.simulateContract({ ...buyCoinCall(key, usdcIn, 0n, account.address, deadline), account });
console.log(`simulation ok: ${usdcIn} USDC units -> ${sim.result} coin units`);
if (SEND) {
  const hash = await platformWallet().writeContract(sim.request);
  await publicClient.waitForTransactionReceipt({ hash });
  console.log(`bought in ${hash}`);
}
