import "server-only";
import { forgetCalendar } from "@/lib/analysis/context";
import { type ExecuteInput, textToHtml } from "@/lib/analysis/input";
import { markExecuted, readAnalysis } from "@/lib/analysis/store";
import { db } from "@/lib/db";
import { createEvent, deleteEvent } from "@/lib/graph/calendar";
import { respondToMessage } from "@/lib/graph/mail";

/**
 * Carries out one (edited) suggestion with plain Graph calls — the model never
 * triggers anything. Returns a short confirmation for the UI.
 */
export async function executeSuggestion(
  userId: string,
  messageId: string,
  index: number,
  input: ExecuteInput,
): Promise<string> {
  const database = db();
  const analysis = readAnalysis(database, userId, messageId);
  if (!analysis) throw new Error("Analyze the email first.");

  let done: string;
  switch (input.kind) {
    case "reply":
    case "replyAll":
    case "forward": {
      await respondToMessage(userId, messageId, {
        kind: input.kind,
        commentHtml: textToHtml(input.text),
        to: input.kind === "forward" ? input.to : undefined,
        draft: input.mode === "draft",
      });
      const what = input.kind === "forward" ? "Forward" : "Reply";
      done =
        input.mode === "draft" ? `${what} saved to Drafts.` : `${what} sent.`;
      break;
    }
    case "createEvent": {
      if (input.end <= input.start)
        throw new Error("The end must be after the start.");
      await createEvent(userId, {
        ...input,
        timeZone: analysis.context.timeZone,
      });
      forgetCalendar(userId);
      done =
        input.attendees.length > 0
          ? "Event created, invitations sent."
          : "Event created.";
      break;
    }
    case "deleteEvent": {
      // Only events the user saw in the context, never an arbitrary id.
      const known = analysis.context.senderEvents.some(
        (e) => e.id === input.eventId,
      );
      if (!known) throw new Error("Unknown event.");
      await deleteEvent(userId, input.eventId);
      forgetCalendar(userId);
      done = "Event deleted.";
      break;
    }
  }
  markExecuted(database, userId, messageId, index);
  return done;
}
