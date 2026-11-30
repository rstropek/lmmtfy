import { AnalysisView } from "@/components/analysis-view";
import { readAnalysis, readSenderNote } from "@/lib/analysis/store";
import { db } from "@/lib/db";
import type { Message } from "@/lib/graph/mail";

/** Stored analysis (if any) + sender note; the client view starts new ones. */
export function AnalysisPanel({
  userId,
  message,
}: {
  userId: string;
  message: Message;
}) {
  const database = db();
  const sender = message.from?.emailAddress.address.toLowerCase() ?? null;
  const stored = readAnalysis(database, userId, message.id);
  return (
    <AnalysisView
      key={message.id}
      messageId={message.id}
      senderAddress={sender}
      senderNote={sender ? readSenderNote(database, userId, sender) : null}
      analysis={
        stored
          ? {
              result: stored.result,
              executed: stored.executed,
              model: stored.model,
              createdAt: stored.createdAt,
              // Only what the view shows; the email bodies stay on the server.
              context: {
                senderEmails: stored.context.senderEmails.map((e) => ({
                  ...e,
                  text: "",
                })),
                senderEvents: stored.context.senderEvents,
                agenda: stored.context.agenda,
                problems: stored.context.problems,
                timeZone: stored.context.timeZone,
              },
            }
          : null
      }
    />
  );
}
