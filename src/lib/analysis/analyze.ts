import "server-only";
import { zodTextFormat } from "openai/helpers/zod";
import { aiClient } from "@/lib/ai/client";
import { gatherContext } from "@/lib/analysis/context";
import {
  ANALYSIS_SYSTEM_PROMPT,
  type AnalysisResult,
  analysisSchema,
  buildAnalysisPrompt,
  buildRefinePrompt,
} from "@/lib/analysis/prompt";
import {
  readAnalysis,
  type StoredAnalysis,
  writeAnalysis,
} from "@/lib/analysis/store";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Message } from "@/lib/graph/mail";

type Turn = { role: "user" | "assistant"; content: string };

async function ask(turns: Turn[]): Promise<AnalysisResult> {
  const response = await aiClient().responses.parse({
    model: env().AI_LARGE_MODEL,
    instructions: ANALYSIS_SYSTEM_PROMPT,
    input: turns,
    text: { format: zodTextFormat(analysisSchema, "analysis") },
    store: false,
  });
  if (!response.output_parsed) {
    throw new Error("The model returned no analysis");
  }
  return response.output_parsed;
}

/** Gathers fresh context and asks the large model; replaces any stored analysis. */
export async function analyzeMessage(
  user: CurrentUser,
  message: Message,
  timeZone: string,
): Promise<StoredAnalysis> {
  const context = await gatherContext(user, message, timeZone);
  const result = await ask([
    { role: "user", content: buildAnalysisPrompt(context) },
  ]);
  const stored: StoredAnalysis = {
    context,
    result,
    executed: [],
    model: env().AI_LARGE_MODEL,
    createdAt: Date.now(),
  };
  writeAnalysis(db(), user.id, message.id, stored);
  return stored;
}

/**
 * One follow-up turn on the stored context ("more formal", "use Du", "any
 * other appointments that day?"). No multi-turn history beyond the last result.
 */
export async function refineAnalysis(
  userId: string,
  messageId: string,
  instruction: string,
): Promise<StoredAnalysis> {
  const previous = readAnalysis(db(), userId, messageId);
  if (!previous) throw new Error("Analyze the email first.");
  const result = await ask([
    { role: "user", content: buildAnalysisPrompt(previous.context) },
    { role: "assistant", content: JSON.stringify(previous.result) },
    { role: "user", content: buildRefinePrompt(instruction) },
  ]);
  const stored: StoredAnalysis = {
    ...previous,
    result,
    executed: [],
    model: env().AI_LARGE_MODEL,
    createdAt: Date.now(),
  };
  writeAnalysis(db(), userId, messageId, stored);
  return stored;
}
