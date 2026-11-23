import type { Agent } from "../agent/types.js";

/**
 * Code checks before an in-character line is published (no model).
 * The plain line always publishes; the persona line only if it passes.
 */

/** Living or recently dead public figures the personas must never claim to be. Extend as needed. */
const BLOCKED_NAMES = [/\belon\b/i, /\bmusk\b/i, /\bsaylor\b/i, /\bbuffett\b/i, /\bjensen\b/i, /\bzuckerberg\b/i, /\bbezos\b/i, /\baltman\b/i, /\bcathie\b/i];
const ADVICE = /\b(you should|you must|go|time to)\s+(buy|sell|hold)\b|\b(buy|sell|hold)\s+(this|now|it)\b|\bnot\s+financial\s+advice\b.*\bbuy\b/i;

export type PersonaCheck = { ok: true } | { ok: false; reason: string };

export function checkInCharacter(agent: Agent, plain: string, inCharacter: string | null, recent: string[] = []): PersonaCheck {
  if (!agent.persona || !inCharacter) return { ok: false, reason: "no persona line" };
  if (inCharacter.length > 300) return { ok: false, reason: "too long" };
  if (BLOCKED_NAMES.some((r) => r.test(inCharacter))) return { ok: false, reason: "names a living person" };
  if (ADVICE.test(inCharacter)) return { ok: false, reason: "reads as advice" };
  if (new RegExp(`\\$?${agent.ticker}\\b`, "i").test(inCharacter) && /\b(buy|pump|moon)\b/i.test(inCharacter)) {
    return { ok: false, reason: "promotes its own coin" };
  }
  const tickers = plain.match(/\b[A-Z]{2,5}c?\b/g) ?? [];
  const nums = plain.match(/\d+(\.\d+)?%?/g) ?? [];
  if (tickers.length && !tickers.some((t) => inCharacter.includes(t.replace(/c$/, "")))) return { ok: false, reason: "drops the ticker" };
  if (nums.length && !nums.some((n) => inCharacter.includes(n))) return { ok: false, reason: "drops the key number" };
  const phrase = agent.persona.catchphrases.find((c) => inCharacter.includes(c));
  if (phrase && recent.some((r) => r.includes(phrase))) return { ok: false, reason: "repeats a recent catchphrase" };
  return { ok: true };
}

export function cleanPlainLine(line: string): string {
  const one = line.replace(/\s+/g, " ").trim();
  const words = one.split(" ");
  return words.length > 30 ? `${words.slice(0, 30).join(" ")}…` : one;
}
