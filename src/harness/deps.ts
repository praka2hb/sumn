import { formatUnits, parseUnits } from "viem";

import type { Agent } from "../agent/types.js";
import { USDC, stockBySymbol } from "../config/addresses.js";
import { livePrice } from "../data/prices.js";
import { newsFor, tagTickers } from "../data/news.js";
import { isUsMarketOpen } from "../market/clock.js";
import { kv } from "../store/db.js";
import { quote as kyberQuote } from "../trade/kyber.js";
import type { WakeContext } from "./context.js";
import { webResearch } from "./openrouter.js";
import { checkPrice } from "../data/oracle.js";
import { usesVenice } from "../venice/funding.js";
import { veniceModel, veniceResearch } from "../venice/model.js";
import { privySigner } from "../wallet/signer.js";
import type { ModelCall } from "./model.js";

const ORIGIN = "0x0000000000000000000000000000000000000001" as const;

/** Production wiring: real clock, Kyber prices/quotes, RSS news, NYSE clock, kill switch from the store. */
export function liveDeps(agent: Agent): Omit<WakeContext, "wake" | "finished" | "events"> & { model?: ModelCall } {
  // Venice: the agent's own wallet signs each request and pays from its prepaid balance (topped up via x402).
  const venice = usesVenice(agent) ? privySigner(agent.wallet!.walletId, agent.wallet!.address) : null;
  return {
    ...(venice ? { model: veniceModel(venice) } : {}),
    agent,
    now: () => Date.now(),
    marketOpen: () => process.env.AGENT_IGNORE_MARKET_HOURS === "1" || isUsMarketOpen(new Date()),
    price: livePrice,
    async news(tickers, hours) {
      const items = await newsFor(tickers, { sinceMs: Date.now() - hours * 3600_000, limit: 60 });
      const names = Object.fromEntries(
        tickers.map((t) => {
          try {
            const s = stockBySymbol(t);
            return [t, [t, s.name.split(/[ ,]/)[0]]];
          } catch {
            return [t, [t]];
          }
        }),
      );
      return tagTickers(items, names);
    },
    async quote(side, ticker, amount) {
      const s = stockBySymbol(ticker);
      const q =
        side === "buy"
          ? await kyberQuote(USDC, s.address, parseUnits(amount.toFixed(6), 6), ORIGIN)
          : await kyberQuote(s.address, USDC, parseUnits(amount.toFixed(s.decimals), s.decimals), ORIGIN);
      return {
        lossBps: q.lossBps,
        quotedAt: q.quotedAt,
        usdIn: q.amountInUsd,
        usdOut: q.amountOutUsd,
        qtyOut: side === "buy" ? Number(formatUnits(q.amountOut, s.decimals)) : Number(formatUnits(q.amountOut, 6)),
      };
    },
    killSwitch: () => process.env.AGENT_KILL_SWITCH === "1" || kv.get<boolean>("kill_switch") === true,
    research: venice ? veniceResearch(venice) : webResearch,
    priceCheck: (ticker) => checkPrice(ticker, livePrice),
  };
}
