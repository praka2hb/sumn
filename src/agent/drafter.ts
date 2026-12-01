import type Anthropic from "@anthropic-ai/sdk";

import { TRADABLE_STOCKS } from "../config/addresses.js";
import { newId } from "../store/db.js";
import { defaultModel, type ModelCall } from "../harness/model.js";
import { PERSONAS, personaById } from "./personas.js";
import type { Agent, Persona } from "./types.js";

/**
 * Plan drafter: one creator sentence (and an optional persona request) -> a full agent plan the creator
 * reviews before launch. The model proposes; code validates (scope, caps, persona safety) and fills gaps.
 */

export type Draft = {
  agent: Agent;
  warnings: string[];
  unavailable: { wanted: string; reason: string; substitute: string | null }[];
  firstQuestions: string[];
  personaRefused: string | null;
};

const LIVING = /\b(elon|musk|saylor|buffett|jensen|huang|zuckerberg|bezos|altman|cathie|wood|dimon|cook|nadella|pichai|trump|biden|harris|vance|obama)\b/i;

const universe = () => TRADABLE_STOCKS.map((s) => `${s.ticker} (${s.name})`).join(", ");

const SUBMIT: Anthropic.Beta.BetaTool = {
  name: "submit_plan",
  description: "Submit the agent plan.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["name", "ticker", "mission", "scope", "benchmark", "rules", "persona", "unavailable", "activity_warning", "first_questions"],
    properties: {
      name: { type: "string", description: "Agent display name, 1-3 words" },
      ticker: { type: "string", description: "3-6 capital letters for the agent's coin" },
      mission: { type: "string", description: "The mission restated in one plain sentence" },
      scope: { type: "array", items: { type: "string" }, description: "Tickers from the tradable universe only, 1-10" },
      benchmark: { type: "string", description: "One ticker from scope: what doing nothing means" },
      rules: {
        type: "object",
        additionalProperties: false,
        required: ["max_position_pct", "max_open_positions", "holding_style"],
        properties: {
          max_position_pct: { type: "integer", description: "5-50" },
          max_open_positions: { type: ["integer", "null"] },
          holding_style: { type: "string", enum: ["hours", "days", "weeks", "long"] },
        },
      },
      persona: {
        type: ["object", "null"],
        additionalProperties: false,
        required: ["curated_id", "name", "kind", "era", "twist", "voice", "catchphrases", "signal_bias", "ritual", "arc_good", "arc_bad", "avoid"],
        description: "Null for no persona. Use curated_id when a curated persona fits; otherwise build an original card.",
        properties: {
          curated_id: { type: ["string", "null"] },
          name: { type: "string" },
          kind: { type: "string", enum: ["historical", "archetype", "original"] },
          era: { type: ["string", "null"] },
          twist: { type: "string" },
          voice: { type: "array", items: { type: "string" } },
          catchphrases: { type: "array", items: { type: "string" } },
          signal_bias: { type: "array", items: { type: "string" } },
          ritual: { type: "string" },
          arc_good: { type: "string", description: "Arc state after a run of right calls" },
          arc_bad: { type: "string", description: "Arc state after a run of wrong calls" },
          avoid: { type: "array", items: { type: "string" } },
        },
      },
      unavailable: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["wanted", "reason", "substitute"],
          properties: { wanted: { type: "string" }, reason: { type: "string" }, substitute: { type: ["string", "null"] } },
        },
      },
      activity_warning: { type: ["string", "null"], description: "If the scope would give fewer than ~4 events (earnings, launches, data) in 30 days, say so and suggest widening" },
      first_questions: { type: "array", items: { type: "string" }, description: "3 questions the first research wake must answer" },
    },
  },
};

function system(): string {
  return `You turn one creator sentence into a plan for an AI stock agent that trades tokenized US stocks on Base, in public.
Tradable universe (the ONLY stocks it can hold): ${universe()}.
Curated personas you may reuse by id: ${PERSONAS.map((p) => `${p.id} (${p.name}: ${p.twist})`).join("; ")}.
Rules:
- Scope: 1-10 tickers from the universe that fit the sentence: core names plus related names whose news moves them. If the sentence wants something not in the universe (a stock, an ETF, shorting, leverage, options), list it in unavailable with the closest substitute or none.
- Benchmark: the scope ticker that best represents "doing nothing".
- Rules: sensible defaults for the style (max_position_pct 5-50).
- Persona: only if the creator asked for one. Reuse listed personas by curated_id when requested. For a custom persona, allow long-dead historical figures (died before ~1950), archetypes or original characters only. Never a living person or someone who died recently, never a company or brand as a character. If the request names one, set persona to null and explain in activity_warning, suggesting an archetype instead.
- Never invent tickers. Call submit_plan once.`;
}

export async function draftAgent(sentence: string, personaRequest: string | null, model: ModelCall = defaultModel): Promise<Draft> {
  const user = `Creator sentence: "${sentence}"\nPersona request: ${personaRequest ? `"${personaRequest}"` : "none"}`;
  const res = await model({
    max_tokens: 4000,
    system: [{ type: "text", text: system() }],
    tools: [SUBMIT],
    messages: [{ role: "user", content: user }],
    output_config: { effort: "low" },
  });
  const call = res.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === "submit_plan");
  if (!call) throw new Error("drafter did not submit a plan");
  return validateDraft(sentence, personaRequest, call.input as RawPlan);
}

type RawPlan = {
  name: string;
  ticker: string;
  mission: string;
  scope: string[];
  benchmark: string;
  rules: { max_position_pct: number; max_open_positions: number | null; holding_style: Agent["rules"]["holdingStyle"] };
  persona: null | {
    curated_id: string | null;
    name: string;
    kind: Persona["kind"];
    era: string | null;
    twist: string;
    voice: string[];
    catchphrases: string[];
    signal_bias: string[];
    ritual: string;
    arc_good: string;
    arc_bad: string;
    avoid: string[];
  };
  unavailable: Draft["unavailable"];
  activity_warning: string | null;
  first_questions: string[];
};

/** Code-side validation: the model proposes, this decides. */
export function validateDraft(sentence: string, personaRequest: string | null, p: RawPlan): Draft {
  const warnings: string[] = [];
  const tradable = new Set(TRADABLE_STOCKS.map((s) => s.ticker));
  const norm = (t: string) => {
    const u = t.trim().toUpperCase();
    return tradable.has(u) ? u : u.endsWith("C") && tradable.has(u.slice(0, -1)) ? u.slice(0, -1) : u; // "NVDAc" -> NVDA
  };
  const scope = [...new Set((p.scope ?? []).map(norm))]
    .filter((t) => {
      if (tradable.has(t)) return true;
      warnings.push(`dropped ${t}: not tradable`);
      return false;
    })
    .slice(0, 10);
  if (!scope.length) throw new Error("plan has no tradable stocks in scope");
  let benchmark = norm(p.benchmark ?? "");
  if (!scope.includes(benchmark)) {
    warnings.push(`benchmark ${benchmark || "(none)"} not in scope; using ${scope[0]}`);
    benchmark = scope[0];
  }
  const ticker = (p.ticker ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 6) || "AGENT";
  if (p.activity_warning) warnings.push(p.activity_warning);

  let persona: Persona | null = null;
  let personaRefused: string | null = null;
  if (personaRequest && LIVING.test(personaRequest)) personaRefused = "names a living or recent public figure; pick a historical figure or an archetype";
  if (!personaRefused) {
    const requestedName = personaRequest?.trim().toLowerCase();
    const selected = PERSONAS.find((c) => c.name.toLowerCase() === requestedName);
    const curated = selected ?? (p.persona?.curated_id ? personaById(p.persona.curated_id) : null);
    if (curated) persona = structuredClone(curated);
    else if (p.persona && LIVING.test(`${p.persona.name} ${p.persona.twist}`)) personaRefused = `persona "${p.persona.name}" looks like a living person`;
    else if (p.persona)
      persona = {
        id: newId("persona"),
        name: p.persona.name,
        kind: p.persona.kind,
        era: p.persona.era ?? undefined,
        twist: p.persona.twist,
        intensity: "medium",
        voice: p.persona.voice.slice(0, 5),
        catchphrases: p.persona.catchphrases.slice(0, 4),
        signalBias: p.persona.signal_bias.slice(0, 5),
        ritual: p.persona.ritual,
        arc: { state: p.persona.arc_good, rules: `3 wrong calls in a row -> ${p.persona.arc_bad}; 3 right -> ${p.persona.arc_good}`, good: p.persona.arc_good, bad: p.persona.arc_bad },
        avoid: [...p.persona.avoid.slice(0, 5), "living people", "advice to readers"],
        label: "Parody character. AI agent trading its own treasury. Not advice.",
      };
  }
  if (personaRefused) warnings.push(`persona refused: ${personaRefused}`);

  const agent: Agent = {
    id: newId("agent"),
    name: (p.name ?? "Agent").slice(0, 30),
    ticker,
    sentence,
    mission: p.mission,
    scope,
    benchmark,
    rules: {
      maxPositionPct: Math.min(50, Math.max(5, Math.round(p.rules?.max_position_pct ?? 30))),
      maxOpenPositions: p.rules?.max_open_positions ?? null,
      holdingStyle: p.rules?.holding_style ?? "days",
      reservePct: 20,
    },
    sources: ["markets news", "company news", "earnings calendar", "web research"],
    persona,
    mode: "paper",
    status: "active",
    createdAt: Date.now(),
  };
  return { agent, warnings, unavailable: p.unavailable ?? [], firstQuestions: (p.first_questions ?? []).slice(0, 5), personaRefused };
}
