"use server";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { clearUnsubscribe } from "@/lib/unsubscribe/store";

/** Empties the entries that were part of the export the user saw. */
export async function resetUnsubscribeList(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/?returnTo=/unsubscribe");
  const exportedAt = Number(formData.get("exportedAt"));
  if (Number.isSafeInteger(exportedAt)) {
    clearUnsubscribe(db(), user.id, exportedAt);
  }
  redirect("/unsubscribe");
}
