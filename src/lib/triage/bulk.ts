import "server-only";
import { deleteRuns } from "@/lib/agent/store";
import { deleteCategorization } from "@/lib/categorization/store";
import { createLimiter } from "@/lib/concurrency";
import { db } from "@/lib/db";
import { GraphError } from "@/lib/graph/client";
import { moveMessage } from "@/lib/graph/mail";
import { forgetMailbox } from "@/lib/mail/warm-cache";

/** Most messages one bulk request may move. */
export const BULK_LIMIT = 200;

const limit = createLimiter(4);

/**
 * Moves the given messages to Deleted Items (deterministic, no AI). Messages
 * that are already gone (404, e.g. trashed in another tab) count as skipped.
 */
export async function trashMessages(
  userId: string,
  messageIds: readonly string[],
): Promise<{ trashed: number; skipped: number; failed: number }> {
  const database = db();
  const results = await Promise.allSettled(
    messageIds.slice(0, BULK_LIMIT).map((id) =>
      limit(async () => {
        try {
          await moveMessage(userId, id, "deleteditems");
          return "trashed" as const;
        } catch (e) {
          if (e instanceof GraphError && e.statusCode === 404) {
            return "skipped" as const;
          }
          throw e;
        } finally {
          deleteCategorization(database, userId, id);
          deleteRuns(database, userId, id);
          forgetMailbox(userId, id);
        }
      }),
    ),
  );
  const counts = { trashed: 0, skipped: 0, failed: 0 };
  for (const r of results) {
    if (r.status === "fulfilled") counts[r.value]++;
    else {
      counts.failed++;
      console.error("Bulk trash failed for a message", r.reason);
    }
  }
  return counts;
}
