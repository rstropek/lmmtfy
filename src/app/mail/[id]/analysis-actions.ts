"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { analyzeMessage, refineAnalysis } from "@/lib/analysis/analyze";
import { executeSuggestion } from "@/lib/analysis/execute";
import { executeInput } from "@/lib/analysis/input";
import { writeSenderNote } from "@/lib/analysis/store";
import { SignInRequiredError } from "@/lib/auth/msal";
import { type CurrentUser, getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getMessage } from "@/lib/graph/mail";
import { messageHref } from "@/lib/mail/href";

export type AnalysisState = { error: string | null; done?: string | null };

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

async function run(
  formData: FormData,
  work: (user: CurrentUser, messageId: string) => Promise<string | null>,
): Promise<AnalysisState> {
  const messageId = field(formData, "messageId");
  if (!messageId) return { error: "Invalid request." };
  const user = await getCurrentUser();
  if (!user)
    redirect(`/?returnTo=${encodeURIComponent(messageHref(messageId))}`);
  try {
    const done = await work(user, messageId);
    refresh();
    return { error: null, done };
  } catch (e) {
    if (e instanceof SignInRequiredError) {
      redirect(
        `/api/auth/signin?returnTo=${encodeURIComponent(messageHref(messageId))}`,
      );
    }
    console.error("Analysis action failed", e);
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

function validTimeZone(value: string): string {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions()
      .timeZone;
  } catch {
    return "UTC";
  }
}

/** Analyze (or re-analyze): fresh context + large model. */
export async function analyzeAction(
  _prev: AnalysisState,
  formData: FormData,
): Promise<AnalysisState> {
  return run(formData, async (user, messageId) => {
    const message = await getMessage(user.id, messageId);
    await analyzeMessage(
      user,
      message,
      validTimeZone(field(formData, "timeZone")),
    );
    return null;
  });
}

/** "Make it more formal", "use Du", "other appointments that day?". */
export async function refineAction(
  _prev: AnalysisState,
  formData: FormData,
): Promise<AnalysisState> {
  const instruction = field(formData, "instruction").trim();
  if (!instruction) return { error: "Type an instruction or question." };
  return run(formData, async (user, messageId) => {
    await refineAnalysis(user.id, messageId, instruction.slice(0, 2000));
    return null;
  });
}

/** Carries out one suggestion as edited by the user. */
export async function executeAction(
  _prev: AnalysisState,
  formData: FormData,
): Promise<AnalysisState> {
  const index = Number(field(formData, "index"));
  const parsed = executeInput.safeParse(Object.fromEntries(formData));
  if (!Number.isSafeInteger(index) || !parsed.success) {
    return {
      error: parsed.success
        ? "Invalid request."
        : `Please check the fields: ${parsed.error.issues.map((i) => i.path.join(".") || i.message).join(", ")}`,
    };
  }
  return run(formData, (user, messageId) =>
    executeSuggestion(user.id, messageId, index, parsed.data),
  );
}

export async function saveSenderNoteAction(
  _prev: AnalysisState,
  formData: FormData,
): Promise<AnalysisState> {
  const sender = field(formData, "sender");
  if (!sender) return { error: "No sender." };
  return run(formData, async (user) => {
    writeSenderNote(
      db(),
      user.id,
      sender,
      field(formData, "note").slice(0, 2000),
      Date.now(),
    );
    return "Note saved.";
  });
}
