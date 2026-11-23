import type { Agent, Wake } from "../agent/types.js";
import type { PriceFn } from "../data/prices.js";
import type { NewsItem } from "../data/news.js";
import type { Quote } from "../trade/kyber.js";

/** Everything a wake can touch. Injected so tests can swap the network, clock and executor. */
export type WakeContext = {
  agent: Agent;
  wake: Wake;
  now: () => number;
  marketOpen: () => boolean;
  price: PriceFn;
  news: (tickers: string[], hours: number) => Promise<NewsItem[]>;
  /** Quote for a paper or live swap: buy = USDC in, sell = stock qty in. */
  quote: (side: "buy" | "sell", ticker: string, amount: number) => Promise<Pick<Quote, "lossBps" | "quotedAt"> & { usdIn: number; usdOut: number; qtyOut: number }>;
  killSwitch: () => boolean;
  /** Stale / frozen check for a stock's price (oracle cross-check). */
  priceCheck: (ticker: string) => Promise<{ fresh: boolean; frozen: boolean; note: string }>;
  /** Web research through an online model; returns a short sourced answer. */
  research: (question: string) => Promise<{ answer: string; sources: string[] }>;
  /** Set when finish_wake is called. */
  finished?: { summary: string; pageLine: string; inCharacter: string | null; evidence: "observed" | "attributed" };
  /** Records written during this wake, for the narrator. */
  events: string[];
};
