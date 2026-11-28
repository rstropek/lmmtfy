"use server";

import { redirect } from "next/navigation";
import { safeReturnTo } from "@/lib/auth/return-to";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { listMailFolders } from "@/lib/graph/mail";
import { setSetting } from "@/lib/settings";

export async function saveSettings(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/?returnTo=/settings");
  const folderId = formData.get("doneFolderId");
  const returnTo = formData.get("returnTo");
  if (typeof folderId === "string" && folderId) {
    // Only accept folders that exist in the user's mailbox.
    const folders = await listMailFolders(user.id);
    if (!folders.some((f) => f.id === folderId)) {
      throw new Error("Unknown mail folder");
    }
    setSetting(db(), user.id, "doneFolderId", folderId);
  } else {
    setSetting(db(), user.id, "doneFolderId", null);
  }
  redirect(
    typeof returnTo === "string" && returnTo
      ? safeReturnTo(returnTo)
      : "/settings?saved=1",
  );
}
