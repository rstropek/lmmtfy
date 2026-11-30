import { AgentView } from "@/components/agent-view";
import { readLatestRun } from "@/lib/agent/store";
import { db } from "@/lib/db";
import type { Message } from "@/lib/graph/mail";
import { readSenderNote } from "@/lib/sender-notes";

/**
 * Agent processing of a regular email: the stored run (replay after a reload,
 * its proposal stays executable) and the sender note. Runs start only when
 * the user asks (cost, and the user may just want to read the email).
 */
export function AgentPanel({
  userId,
  message,
}: {
  userId: string;
  message: Message;
}) {
  const database = db();
  const sender = message.from?.emailAddress.address.toLowerCase() ?? null;
  const stored = readLatestRun(database, userId, message.id);
  return (
    <AgentView
      key={message.id}
      messageId={message.id}
      senderAddress={sender}
      senderNote={sender ? readSenderNote(database, userId, sender) : null}
      stored={
        stored
          ? {
              runId: stored.id,
              timeline: stored.timeline,
              executed: stored.executed,
              instruction: stored.instruction,
            }
          : null
      }
    />
  );
}
