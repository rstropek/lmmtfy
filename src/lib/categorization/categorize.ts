import "server-only";
import { zodTextFormat } from "openai/helpers/zod";
import { aiClient } from "@/lib/ai/client";
import {
  buildCategorizationPrompt,
  CATEGORIZATION_SYSTEM_PROMPT,
  categorizationSchema,
  clampConfidence,
} from "@/lib/categorization/prompt";
import {
  type Categorization,
  readCategorization,
  writeCategorization,
} from "@/lib/categorization/store";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { getMessage, getMessageHeaders, type Message } from "@/lib/graph/mail";

const globalForInflight = globalThis as unknown as {
  emailButlerCategorizing?: Map<string, Promise<Categorization>>;
};
// Dedupes concurrent requests for the same message (e.g. two tabs, re-renders).
globalForInflight.emailButlerCategorizing ??= new Map();
const inflight = globalForInflight.emailButlerCategorizing;

/** Cached categorization of `message`, asking the small model on a cache miss. */
export async function getCategorization(
  userId: string,
  message: Message,
): Promise<Categorization> {
  const cached = readCategorization(db(), userId, message.id);
  if (cached) return cached;

  const key = `${userId}\n${message.id}`;
  let pending = inflight.get(key);
  if (!pending) {
    pending = categorize(userId, message).finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  return pending;
}

/** Like `getCategorization`, but fetches the message only on a cache miss. */
export async function getCategorizationById(
  userId: string,
  messageId: string,
): Promise<Categorization> {
  const cached = readCategorization(db(), userId, messageId);
  if (cached) return cached;
  return getCategorization(userId, await getMessage(userId, messageId));
}

async function categorize(
  userId: string,
  message: Message,
): Promise<Categorization> {
  // Headers carry the strongest bulk signals; categorize without them if Graph fails.
  const headers = await getMessageHeaders(userId, message.id).catch(() => []);
  const model = env().AI_SMALL_MODEL;
  const response = await aiClient().responses.parse({
    model,
    instructions: CATEGORIZATION_SYSTEM_PROMPT,
    input: buildCategorizationPrompt({ ...message, headers }),
    text: { format: zodTextFormat(categorizationSchema, "categorization") },
    store: false,
  });
  const parsed = response.output_parsed;
  if (!parsed) throw new Error("The model returned no categorization");

  const result: Categorization = {
    category: parsed.category,
    confidence: clampConfidence(parsed.confidence),
    reason: parsed.reason,
    unsubscribe: parsed.category === "regular" ? null : parsed.unsubscribe,
    model,
    createdAt: Date.now(),
    keptAt: null,
  };
  writeCategorization(db(), userId, message.id, result);
  return result;
}
