"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { dispose, executeOperation } from "@/lib/agent/execute";
import { DISPOSITIONS, operationSchema } from "@/lib/agent/operations";
import { readRun } from "@/lib/agent/store";
import { SignInRequiredError } from "@/lib/auth/msal";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { messageHref } from "@/lib/mail/href";
import { writeSenderNote } from "@/lib/sender-notes";
import { DoneFolderMissingError } from "@/lib/triage/triage";

export type OperationResult = { index: number; ok: boolean; message: string };
export type ExecuteState = {
  error: string | null;
  results: OperationResult[];
};

const executeSchema = z.object({
  messageId: z.string().min(1),
  runId: z.string().min(1),
  operations: z.array(
    z.object({ index: z.number().int().min(0), op: z.unknown() }),
  ),
  disposition: z.enum(DISPOSITIONS),
});

function signIn(messageId: string): never {
  redirect(
    `/api/auth/signin?returnTo=${encodeURIComponent(messageHref(messageId))}`,
  );
}

/**
 * Executes the selected (edited) operations in order, then the disposition,
 * and goes to the next email. The disposition only runs when every selected
 * operation succeeded; executed ones are skipped when the user retries.
 */
export async function executeProposalAction(
  input: z.input<typeof executeSchema>,
): Promise<ExecuteState> {
  const parsed = executeSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid request.", results: [] };
  const { messageId, runId, operations, disposition } = parsed.data;
  const user = await getCurrentUser();
  if (!user)
    redirect(`/?returnTo=${encodeURIComponent(messageHref(messageId))}`);

  const run = readRun(db(), user.id, runId);
  if (!run || run.messageId !== messageId || !run.result) {
    return { error: "This proposal no longer exists.", results: [] };
  }

  const results: OperationResult[] = [];
  for (const { index, op } of operations) {
    if (run.executed.includes(index)) {
      results.push({ index, ok: true, message: "Already done." });
      continue;
    }
    const valid = operationSchema.safeParse(op);
    if (!valid.success) {
      results.push({
        index,
        ok: false,
        message: `Please check: ${valid.error.issues.map((i) => i.path.join(".") || i.message).join(", ")}`,
      });
      continue;
    }
    try {
      results.push({
        index,
        ok: true,
        message: await executeOperation(user.id, run, index, valid.data),
      });
      run.executed.push(index);
    } catch (e) {
      if (e instanceof SignInRequiredError) signIn(messageId);
      console.error("Operation failed", e);
      results.push({
        index,
        ok: false,
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }
  if (results.some((r) => !r.ok)) {
    return {
      error: "Not all operations succeeded; the email stays in the inbox.",
      results,
    };
  }

  let next: string;
  try {
    next = await dispose(user.id, messageId, disposition);
  } catch (e) {
    if (e instanceof SignInRequiredError) signIn(messageId);
    console.error("Disposition failed", e);
    return {
      error:
        e instanceof DoneFolderMissingError
          ? e.message
          : `Operations done, but the email could not be moved: ${e instanceof Error ? e.message : String(e)}`,
      results,
    };
  }
  redirect(next);
}

export type NoteState = { error: string | null; done: string | null };

export async function saveSenderNoteAction(
  _prev: NoteState,
  formData: FormData,
): Promise<NoteState> {
  const messageId = formData.get("messageId");
  const sender = formData.get("sender");
  const note = formData.get("note");
  if (
    typeof messageId !== "string" ||
    typeof sender !== "string" ||
    !sender ||
    typeof note !== "string"
  ) {
    return { error: "Invalid request.", done: null };
  }
  const user = await getCurrentUser();
  if (!user)
    redirect(`/?returnTo=${encodeURIComponent(messageHref(messageId))}`);
  writeSenderNote(db(), user.id, sender, note.slice(0, 2000), Date.now());
  refresh();
  return { error: null, done: "Note saved." };
}
