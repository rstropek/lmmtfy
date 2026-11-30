import "server-only";
import { createAzure } from "@ai-sdk/azure";
import {
  DefaultAzureCredential,
  getBearerTokenProvider,
} from "@azure/identity";
import { Agent } from "@mastra/core/agent";
import { Mastra } from "@mastra/core/mastra";
import type { MastraDBMessage } from "@mastra/core/memory";
import type { ProcessInputStepArgs, Processor } from "@mastra/core/processors";
import type { RequestContext } from "@mastra/core/request-context";
import { InMemoryStore } from "@mastra/core/storage";
import { AGENT_INSTRUCTIONS } from "@/lib/agent/instructions";
import { agentTools } from "@/lib/agent/tools";
import { AiNotConfiguredError } from "@/lib/ai/client";
import { env } from "@/lib/env";

// Mastra reports feature usage to PostHog unless disabled; email data never
// goes there, but nothing should leave the app unasked.
process.env.MASTRA_TELEMETRY_DISABLED ??= "1";

/** Called by the steering processor before every model request of a run. */
export type StepHooks = {
  /** Messages to append before this step: steering, or app reminders. */
  takeQueued(): { type: "user" | "reactive"; text: string }[];
  /** History as sent with this request (for "stop and steer"). */
  onRequest(messages: MastraDBMessage[]): void;
};

export const STEP_HOOKS_KEY = "emailButlerStepHooks";

/**
 * Appends queued steering messages as user signals before the next model
 * request. Signals (unlike `messageList.add`) start a new response message,
 * so the history stays append-only — GPT-6.2 drops its reasoning after edits
 * to earlier history.
 */
const steeringProcessor = {
  id: "email-butler-steering",
  async processInputStep({
    requestContext,
    sendSignal,
    messageList,
  }: ProcessInputStepArgs) {
    const hooks = (requestContext as RequestContext | undefined)?.get(
      STEP_HOOKS_KEY,
    ) as StepHooks | undefined;
    if (!hooks) return;
    for (const { type, text } of hooks.takeQueued()) {
      await sendSignal?.({ type, contents: text });
    }
    hooks.onRequest(structuredClone(messageList.get.all.db()));
  },
} satisfies Processor;

function model() {
  const endpoint = env().AZURE_OPENAI_ENDPOINT;
  if (!endpoint) throw new AiNotConfiguredError();
  const azure = createAzure({
    baseURL: new URL("openai/v1", endpoint).toString(),
    tokenProvider: getBearerTokenProvider(
      new DefaultAzureCredential(),
      "https://cognitiveservices.azure.com/.default",
    ),
  });
  // Responses API (azure(...) is Responses; azure.chat(...) would not be).
  return azure(env().AI_LARGE_MODEL);
}

/**
 * Request options of every model call of a run. They must not change within
 * a run: model, tools and instructions are part of the cached prefix.
 * `store: false` makes the provider request encrypted reasoning and send it
 * back on every step (verified with @ai-sdk/azure 4.0.133).
 */
export function providerOptions() {
  return {
    azure: {
      reasoningEffort: env().AI_REASONING_EFFORT,
      reasoningSummary: "auto",
      store: false,
      promptCacheOptions: { ttl: "30m" },
    },
  } as const;
}

let singleton: { agent: Agent; mastra: Mastra } | undefined;

/**
 * The agent, created once per module load (not on globalThis, so edits to
 * instructions/tools apply after a hot reload). A live run keeps the agent it
 * started with; suspended runs live in Mastra's in-memory store, because runs
 * are live sessions and don't survive a restart by design.
 */
export function emailAgent(): Agent {
  if (!singleton) {
    const agent = new Agent({
      id: "email-butler",
      name: "Email Butler",
      instructions: AGENT_INSTRUCTIONS,
      model: model(),
      tools: agentTools,
      inputProcessors: [steeringProcessor],
    });
    const mastra = new Mastra({
      agents: { emailButler: agent },
      storage: new InMemoryStore({ id: "email-butler-runs" }),
      logger: false,
    });
    singleton = { agent, mastra };
  }
  return singleton.agent;
}
