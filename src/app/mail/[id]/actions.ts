"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { SignInRequiredError } from "@/lib/auth/msal";
import { getCurrentUser } from "@/lib/auth/session";
import { messageHref } from "@/lib/mail/href";
import { TRIAGE_ACTIONS, type TriageAction, triage } from "@/lib/triage/triage";

export type TriageState = { error: string | null };

function isTriageAction(value: unknown): value is TriageAction {
  return (TRIAGE_ACTIONS as readonly unknown[]).includes(value);
}

export async function triageAction(
  _prev: TriageState,
  formData: FormData,
): Promise<TriageState> {
  const messageId = formData.get("messageId");
  const action = formData.get("action");
  if (typeof messageId !== "string" || !messageId || !isTriageAction(action)) {
    return { error: "Invalid request." };
  }
  const user = await getCurrentUser();
  if (!user)
    redirect(`/?returnTo=${encodeURIComponent(messageHref(messageId))}`);

  let next: string;
  try {
    next = await triage(
      user.id,
      messageId,
      action,
      formData.get("unsubscribe") === "on",
    );
  } catch (e) {
    if (e instanceof SignInRequiredError) {
      redirect(
        `/api/auth/signin?returnTo=${encodeURIComponent(messageHref(messageId))}`,
      );
    }
    console.error("Triage failed", e);
    return { error: e instanceof Error ? e.message : String(e) };
  }
  if (next === messageHref(messageId)) {
    refresh();
    return { error: null };
  }
  redirect(next);
}
