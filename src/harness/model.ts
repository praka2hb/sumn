import type Anthropic from "@anthropic-ai/sdk";
import type { MessageCreateParamsNonStreaming } from "@anthropic-ai/sdk/resources/beta/messages/messages";

import { openrouter } from "./openrouter.js";

/**
 * The model boundary. The harness uses one internal message format (Anthropic-style content blocks);
 * the provider adapter translates. Default provider: OpenRouter (src/harness/openrouter.ts).
 * Tests pass a scripted fake with the same signature.
 */

export type ModelRequest = Omit<MessageCreateParamsNonStreaming, "model" | "betas" | "fallbacks">;
export type ModelResponse = Anthropic.Beta.BetaMessage;
export type ModelCall = (req: ModelRequest) => Promise<ModelResponse>;

export const defaultModel: ModelCall = openrouter;
