import "server-only";
import { deleteRuns } from "@/lib/agent/store";
import {
  deleteCategorization,
  readCategorization,
  setKept,
} from "@/lib/categorization/store";
import { db } from "@/lib/db";
import {
  getMessageSummary,
  getNavigation,
  markAsRead,
  moveMessage,
} from "@/lib/graph/mail";
import { messageHref } from "@/lib/mail/href";
import { forgetMailbox } from "@/lib/mail/warm-cache";
import { getSetting } from "@/lib/settings";
import { addToUnsubscribeList } from "@/lib/unsubscribe/store";

export const TRIAGE_ACTIONS = ["trash", "done", "keep", "unkeep"] as const;
export type TriageAction = (typeof TRIAGE_ACTIONS)[number];

export class DoneFolderMissingError extends Error {
  constructor() {
    super("Choose a Done folder in Settings first.");
    this.name = "DoneFolderMissingError";
  }
}

/**
 * Deterministic handling of a triage decision (no AI involved).
 * Returns where to go next: the next message to process for trash/done,
 * the same message for keep/unkeep.
 */
export async function triage(
  userId: string,
  messageId: string,
  action: TriageAction,
  unsubscribe: boolean,
): Promise<string> {
  const database = db();
  const summary = await getMessageSummary(userId, messageId);

  if (unsubscribe && summary.from) {
    addToUnsubscribeList(database, userId, {
      senderAddress: summary.from.emailAddress.address,
      senderName: summary.from.emailAddress.name,
      instructions:
        readCategorization(database, userId, messageId)?.unsubscribe ?? null,
      subject: summary.subject,
      addedAt: Date.now(),
    });
  }

  if (action === "keep" || action === "unkeep") {
    setKept(database, userId, messageId, action === "keep" ? Date.now() : null);
    return messageHref(messageId);
  }

  if (action === "trash") {
    await moveMessage(userId, messageId, "deleteditems");
  } else {
    const doneFolderId = getSetting(database, userId, "doneFolderId");
    if (!doneFolderId) throw new DoneFolderMissingError();
    await markAsRead(userId, messageId);
    await moveMessage(userId, messageId, doneFolderId);
  }
  deleteCategorization(database, userId, messageId);
  deleteRuns(database, userId, messageId);
  forgetMailbox(userId, messageId);

  // Keyset navigation still works now that the message is gone from the inbox.
  const { olderId, newerId } = await getNavigation(userId, summary);
  const next = olderId ?? newerId;
  return next ? messageHref(next) : "/";
}
