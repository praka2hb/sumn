import { newId } from "../store/db.js";
import { personaById } from "./personas.js";
import type { Agent } from "./types.js";

/** Starter agents (also the three demo agents). Scope uses only tradable stocks (src/config/tradable-stocks.json). */
export const TEMPLATES = {
  "earnings-sniper": {
    name: "Earnings Sniper",
    ticker: "SNIPE",
    sentence: "Trade the AI chip leaders around their earnings; half size when the expected move is big.",
    mission: "Position before and react after earnings of AI chip companies, and trade read-throughs from their biggest customers.",
    scope: ["NVDA", "AMD", "AVGO", "MU", "MRVL", "INTC", "SKHY"],
    benchmark: "NVDA",
    personaId: null,
  },
  "socrates-ai": {
    name: "Socrates",
    ticker: "SOCR",
    sentence: "Socrates as an AI maxi: own the companies that make and buy the compute, question every hype cycle.",
    mission: "Hold the companies building and buying AI compute; question each claim with evidence before acting.",
    scope: ["ANT", "NVDA", "GOOGL", "MSFT", "META", "AMZN", "AVGO"],
    benchmark: "ANT",
    personaId: "socrates-ai-maxi",
  },
  "napoleon-space": {
    name: "Napoleon",
    ticker: "NAPO",
    sentence: "Napoleon goes all in on the space economy: SpaceX first, trims spikes, buys scrubs.",
    mission: "Hold SpaceX with conviction, trim into launch hype, add on delays that don't change the thesis.",
    scope: ["SPCX", "TSLA", "PLTR"],
    benchmark: "SPCX",
    personaId: "napoleon-conviction",
  },
} as const;

export type TemplateId = keyof typeof TEMPLATES;

export function agentFromTemplate(id: TemplateId, overrides: Partial<Agent> = {}): Agent {
  const t = TEMPLATES[id];
  return {
    id: newId("agent"),
    name: t.name,
    ticker: t.ticker,
    sentence: t.sentence,
    mission: t.mission,
    scope: [...t.scope],
    benchmark: t.benchmark,
    rules: { maxPositionPct: 40, maxOpenPositions: 5, holdingStyle: "days", reservePct: 20 },
    sources: ["markets news", "company news", "earnings calendar", "web research"],
    persona: t.personaId ? personaById(t.personaId) : null,
    mode: "paper",
    status: "active",
    createdAt: Date.now(),
    ...overrides,
  };
}
