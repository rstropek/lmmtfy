"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { SignInRequiredError } from "@/lib/auth/msal";
import { getCurrentUser } from "@/lib/auth/session";
import { BULK_LIMIT, trashMessages } from "@/lib/triage/bulk";

export type BulkState = { message: string | null; error: string | null };

export async function bulkTrashAction(
  _prev: BulkState,
  formData: FormData,
): Promise<BulkState> {
  const ids = formData
    .getAll("ids")
    .filter((v): v is string => typeof v === "string" && v.length > 0);
  const returnTo = formData.get("returnTo");
  const self = typeof returnTo === "string" ? returnTo : "/";
  if (ids.length === 0) return { message: null, error: "Nothing selected." };
  if (ids.length > BULK_LIMIT) {
    return { message: null, error: `Select at most ${BULK_LIMIT} emails.` };
  }
  const user = await getCurrentUser();
  if (!user) redirect(`/?returnTo=${encodeURIComponent(self)}`);

  try {
    const { trashed, skipped, failed } = await trashMessages(user.id, ids);
    refresh();
    const parts = [
      `Moved ${trashed} email${trashed === 1 ? "" : "s"} to trash.`,
    ];
    if (skipped) parts.push(`${skipped} were already gone.`);
    return {
      message: parts.join(" "),
      error: failed ? `${failed} could not be moved; try again.` : null,
    };
  } catch (e) {
    if (e instanceof SignInRequiredError) {
      redirect(`/api/auth/signin?returnTo=${encodeURIComponent(self)}`);
    }
    throw e;
  }
}
