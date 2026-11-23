import type { Abi } from "viem";

import factory from "./StockHooksFactory.json" with { type: "json" };
import hook from "./StockHooksHook.json" with { type: "json" };
import router from "./StockHooksRouter.json" with { type: "json" };

// Copied from stockhooks/contracts/out (the agent-fee redeploy). Re-copy if the contracts change.
export const factoryAbi = factory as Abi;
export const hookAbi = hook as Abi;
export const routerAbi = router as Abi;
