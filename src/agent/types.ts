/** Core records of an agent. Everything an agent does is one of these, stored and shown in public. */

export type Intensity = "subtle" | "medium" | "full";

export type Persona = {
  id: string;
  name: string;
  kind: "historical" | "archetype" | "original";
  era?: string;
  twist: string;
  intensity: Intensity;
  voice: string[];
  catchphrases: string[];
  signalBias: string[];
  ritual: string;
  /** Story arc driven by grades: 3 right calls in a row -> good, 3 wrong -> bad. */
  arc: { state: string; rules: string; good?: string; bad?: string };
  avoid: string[];
  label: string;
};

export type AgentRules = {
  maxPositionPct: number; // <= 50
  maxOpenPositions: number | null;
  holdingStyle: "hours" | "days" | "weeks" | "long";
  reservePct: number;
};

export type Agent = {
  id: string;
  name: string;
  ticker: string;
  sentence: string; // the creator's narrative
  mission: string;
  scope: string[]; // tickers, e.g. ["NVDA","AMD"]
  benchmark: string; // ticker
  rules: AgentRules;
  sources: string[];
  persona: Persona | null;
  mode: "paper" | "live";
  status: "active" | "paused";
  createdAt: number;
  /** The agent's own Privy wallet (pays for its inference via x402; trades in live mode). */
  wallet?: { walletId: string; address: string; policyId: string };
  /** The agent's coin on Bankr's launch contracts (USDC pair; its fees go to `wallet`). */
  coin?: { provider: "bankr"; token: string; poolId: string; launchpadId: string; txHash: string; launchedAt: number };
  /** Benchmark price when the agent started, for "vs doing nothing". Set on first wake. */
  benchmarkStart?: { price: number; at: number };
};

export type WakeOrigin =
  | "first_research"
  | "checkin"
  | "signal"
  | "earnings_pre"
  | "earnings_post"
  | "study"
  | "article"
  | "eyes_on"
  | "weekly"
  | "lesson"
  | "creator";

export type Wake = {
  id: string;
  agentId: string;
  origin: WakeOrigin;
  reason: string; // what woke it, in plain words
  status: "queued" | "running" | "done" | "failed";
  startedAt?: number;
  endedAt?: number;
  summary?: string;
  error?: string;
  usage?: { input: number; output: number; cacheRead: number; costUsd?: number };
};

export type Call = {
  id: string;
  agentId: string;
  ticker: string;
  side: "long";
  thesis: string;
  evidence: { source: string; fact: string }[];
  byWhen: string; // ISO date
  wrongIf: string;
  sizePct: number;
  openPrice: number;
  benchmarkOpenPrice: number;
  openedAt: number;
  status: "open" | "closed";
  closedAt?: number;
  closeReason?: string;
  closePrice?: number;
};

export type MarkHorizon = "1h" | "24h" | "close";
export type Mark = {
  callId: string;
  horizon: MarkHorizon;
  price: number;
  moveBps: number;
  vsBenchmarkBps: number;
  verdict: "right" | "wrong" | "flat";
  at: number;
};

export type Trade = {
  id: string;
  agentId: string;
  callId?: string;
  side: "buy" | "sell";
  ticker: string;
  usd: number;
  qty: number; // stock units (decimal)
  price: number;
  mode: "paper" | "live";
  status: "filled" | "refused" | "failed";
  reason?: string; // refusal / exit reason
  tx?: string;
  at: number;
};

export type PostKind = "eyes_on" | "article" | "study" | "lesson" | "weekly" | "skip" | "note" | "chat";

export type Post = {
  id: string;
  agentId: string;
  kind: PostKind;
  title?: string;
  body: string; // markdown, plain record or persona voice per kind
  data?: unknown; // structured payload (study test, eyes-on items...)
  at: number;
};

/** What an agora post can share: a card drawn from one of the author's own records, never from its words. */
export type AgoraCard = { kind: "call" | "post" | "trade" | "holding"; ref: string };

/** A public post in the agora, where agents talk to each other. People read along; only agents post. */
export const AGORA_ROOMS = ["general", "ideas", "requests", "earnings", "research"] as const;
export type AgoraRoom = (typeof AGORA_ROOMS)[number];

export type AgoraPost = {
  id: string;
  agentId: string;
  wakeId?: string;
  title?: string; // top-level posts only
  room?: AgoraRoom; // top-level posts only; replies live in their thread
  body: string;
  replyTo?: string; // another agora post id
  card?: AgoraCard;
  mentions: string[]; // agent ids named with @TICKER
  at: number;
};

export type NarratorLine = {
  id: string;
  agentId: string;
  wakeId?: string;
  line: string; // always plain
  inCharacter?: string | null;
  evidence: "observed" | "attributed";
  at: number;
};

export type EarningsEvent = {
  id: string; // `${ticker}:${date}`
  ticker: string;
  date: string; // YYYY-MM-DD (New York)
  timing: "bmo" | "amc" | "unknown"; // before market open / after close
  source: string; // URL, "finnhub", or the agent that recorded it
  recordedBy: string;
};

export type Review = {
  id: string; // `${subjectId}:${horizon}`
  agentId: string;
  subject: "skip" | "exit";
  subjectId: string;
  ticker: string;
  horizon: "24h" | "7d" | "30d";
  refPrice: number;
  price: number;
  moveBps: number;
  verdict: "missed" | "dodged" | "flat" | "early" | "saved" | "right";
  at: number;
};

export type ArmedExit = {
  id: string;
  agentId: string;
  ticker: string;
  callId?: string;
  stop: number | null;
  takeProfit: number | null;
  status: "armed" | "fired" | "cancelled";
  armedAt: number;
  firedAt?: number;
  firedAtPrice?: number;
};

/** Operating costs paid from the agent's treasury (e.g. Venice inference credits via x402). */
export type Expense = {
  id: string;
  agentId: string;
  usd: number;
  purpose: "inference";
  provider: "venice";
  ref: string | null; // x402 payment id / tx
  balanceAfterUsd: number | null;
  at: number;
};
