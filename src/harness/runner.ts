import type Anthropic from "@anthropic-ai/sdk";

import type { Agent, NarratorLine, Wake, WakeOrigin } from "../agent/types.js";
import { agents, narrator, newId, transcripts, wakes } from "../store/db.js";
import { buildBrief } from "./brief.js";
import type { WakeContext } from "./context.js";
import { defaultModel, type ModelCall } from "./model.js";
import { takeSpend } from "./openrouter.js";
import { checkInCharacter, cleanPlainLine } from "./narrator.js";
import { systemPrompt } from "./prompts.js";
import { SESSIONS } from "./sessions.js";
import { runTool, toolsFor } from "./tools.js";

type Msg = Anthropic.Beta.BetaMessageParam;

export type WakeResult = {
  wake: Wake;
  line: NarratorLine | null;
  turns: number;
  toolCalls: { name: string; input: unknown; isError: boolean }[];
};

/**
 * Runs one wake: one session of one kind for one agent.
 *   brief -> model -> tools -> ... -> finish_wake -> narrator line
 * History is append-only (assistant content is passed back unchanged), so thinking blocks stay valid.
 */
export async function runWake(
  deps: Omit<WakeContext, "wake" | "finished" | "events"> & { model?: ModelCall },
  origin: WakeOrigin,
  reason: string,
): Promise<WakeResult> {
  const spec = SESSIONS[origin];
  const model = deps.model ?? defaultModel;
  const wake: Wake = { id: newId("wake"), agentId: deps.agent.id, origin, reason, status: "running", startedAt: deps.now() };
  wakes.save(wake);
  const ctx: WakeContext = { ...deps, wake, events: [] };
  if (!deps.agent.benchmarkStart) {
    const b = await deps.price(deps.agent.benchmark);
    if (b) {
      deps.agent.benchmarkStart = { price: b.usd, at: deps.now() };
      agents.save(deps.agent);
    }
  }

  const tools: Anthropic.Beta.BetaToolUnion[] = [...toolsFor(spec.web ? [...spec.tools, "web_research"] : spec.tools)];
  const system: Anthropic.Beta.BetaTextBlockParam[] = [{ type: "text", text: systemPrompt(deps.agent, spec), cache_control: { type: "ephemeral" } }];
  const messages: Msg[] = [{ role: "user", content: await buildBrief(ctx) }];
  const toolCalls: WakeResult["toolCalls"] = [];
  const usage = { input: 0, output: 0, cacheRead: 0, costUsd: 0 };
  takeSpend(); // reset: spend is attributed per wake (wakes run one at a time)
  let turns = 0;
  let nudged = false;

  try {
    while (!ctx.finished && turns < spec.maxTurns) {
      turns++;
      const res = await model({
        max_tokens: 16000,
        system,
        tools,
        messages,
        output_config: { effort: spec.effort },
      });
      usage.input += res.usage.input_tokens;
      usage.output += res.usage.output_tokens;
      usage.cacheRead += res.usage.cache_read_input_tokens ?? 0;
      messages.push({ role: "assistant", content: res.content as Anthropic.Beta.BetaContentBlockParam[] });

      if (res.stop_reason === "refusal") throw new Error(`model refused (${res.stop_details?.category ?? "unknown"})`);
      if (res.stop_reason === "max_tokens") throw new Error("model hit max_tokens");
      if (res.stop_reason === "pause_turn") continue; // server tool paused; send back to continue

      const uses = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (!uses.length) {
        if (nudged) throw new Error("ended without calling finish_wake");
        nudged = true;
        messages.push({ role: "user", content: "Finish this wake by calling finish_wake." });
        continue;
      }
      // Execute in order (some depend on earlier ones, e.g. open_call then trade); return all results in one message.
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const u of uses) {
        const r = await runTool(ctx, u.name, (u.input ?? {}) as Record<string, unknown>);
        toolCalls.push({ name: u.name, input: u.input, isError: r.isError });
        results.push({ type: "tool_result", tool_use_id: u.id, content: r.content, ...(r.isError ? { is_error: true } : {}) });
      }
      messages.push({ role: "user", content: results });
    }
    if (!ctx.finished) throw new Error(`no finish_wake within ${spec.maxTurns} turns`);

    const plain = cleanPlainLine(ctx.finished.pageLine);
    const recent = narrator.forAgent(deps.agent.id, 3).map((l) => l.inCharacter ?? "");
    const persona = checkInCharacter(deps.agent, plain, ctx.finished.inCharacter, recent);
    const line: NarratorLine = {
      id: newId("line"),
      agentId: deps.agent.id,
      wakeId: wake.id,
      line: plain,
      inCharacter: persona.ok ? ctx.finished.inCharacter : null,
      evidence: ctx.events.some((e) => /bought|sold|opened call|closed call/.test(e)) ? "observed" : ctx.finished.evidence,
      at: deps.now(),
    };
    narrator.save(line);
    usage.costUsd = takeSpend();
    Object.assign(wake, { status: "done", endedAt: deps.now(), summary: ctx.finished.summary, usage });
    wakes.save(wake);
    transcripts.save(wake.id, deps.agent.id, { system: system[0].text, messages, events: ctx.events, personaCheck: persona });
    return { wake, line, turns, toolCalls };
  } catch (e) {
    usage.costUsd = takeSpend();
    Object.assign(wake, { status: "failed", endedAt: deps.now(), error: e instanceof Error ? e.message : String(e), usage });
    wakes.save(wake);
    transcripts.save(wake.id, deps.agent.id, { system: system[0].text, messages, events: ctx.events, error: wake.error });
    return { wake, line: null, turns, toolCalls };
  }
}

export type { Agent };
