import "server-only";
import { forgetCalendar } from "@/lib/agent/calendar";
import {
  type Disposition,
  eventRefOf,
  type Operation,
  operationProblem,
} from "@/lib/agent/operations";
import { deleteRuns, markExecuted, type StoredRun } from "@/lib/agent/store";
import { db } from "@/lib/db";
import {
  cancelEvent,
  createEvent,
  deleteEvent,
  getEvent,
  respondToEvent,
  updateEvent,
} from "@/lib/graph/calendar";
import {
  getMessageSummary,
  getNavigation,
  markAsRead,
  respondToMessage,
  sendNewMessage,
} from "@/lib/graph/mail";
import { messageHref } from "@/lib/mail/href";
import { escapeHtml } from "@/lib/mail/sandbox";
import { forgetMailbox } from "@/lib/mail/warm-cache";
import { triage } from "@/lib/triage/triage";

/** Plain text → HTML for Graph (escaped, line breaks kept). */
export function textToHtml(text: string): string {
  return escapeHtml(text).replaceAll(/\r?\n/g, "<br>");
}

/**
 * Carries out one (edited) operation with plain Graph calls; the model never
 * triggers anything. Event operations only accept events the agent saw in
 * this run. Returns a short confirmation for the UI.
 */
export async function executeOperation(
  userId: string,
  run: StoredRun,
  index: number,
  op: Operation,
): Promise<string> {
  const problem = operationProblem(op);
  if (problem) throw new Error(problem);
  const ref = eventRefOf(op);
  const eventId = ref ? run.refs[ref] : null;
  if (ref && !eventId) throw new Error(`Unknown event ${ref}.`);
  const timeZone = run.result?.timeZone ?? "UTC";
  const draft = "mode" in op && op.mode === "draft";

  let done: string;
  switch (op.kind) {
    case "reply":
    case "replyAll":
    case "forward":
      await respondToMessage(userId, run.messageId, {
        kind: op.kind,
        commentHtml: textToHtml(op.text),
        to: op.kind === "forward" ? op.to : undefined,
        cc: op.kind === "forward" ? op.cc : undefined,
        draft,
      });
      done = `${op.kind === "forward" ? "Forward" : "Reply"} ${draft ? "saved to Drafts" : "sent"}.`;
      break;
    case "sendEmail":
      await sendNewMessage(userId, {
        to: op.to,
        cc: op.cc,
        subject: op.subject,
        html: textToHtml(op.text),
        draft,
      });
      done = `Email ${draft ? "saved to Drafts" : "sent"}.`;
      break;
    case "createEvent":
      await createEvent(userId, { ...op, timeZone });
      done =
        op.attendees.length > 0
          ? "Event created, invitations sent."
          : "Event created.";
      break;
    case "updateEvent":
      await updateEvent(userId, eventId as string, {
        subject: op.subject ?? undefined,
        start: op.start ?? undefined,
        end: op.end ?? undefined,
        location: op.location ?? undefined,
        showAs: op.showAs ?? undefined,
        timeZone,
      });
      done = "Event updated.";
      break;
    case "deleteEvent": {
      const event = await getEvent(userId, eventId as string);
      if (event.isOrganizer && event.attendees.length > 0) {
        await cancelEvent(userId, event.id, op.comment ?? "");
        done = "Meeting cancelled, attendees notified.";
      } else {
        await deleteEvent(userId, event.id);
        done = "Event deleted.";
      }
      break;
    }
    case "respondToEvent":
      await respondToEvent(
        userId,
        eventId as string,
        op.response,
        op.comment ?? "",
        op.sendResponse,
      );
      done = {
        accept: "Accepted.",
        tentative: "Tentatively accepted.",
        decline: "Declined.",
      }[op.response];
      break;
  }
  if (ref || op.kind === "createEvent") forgetCalendar(userId);
  markExecuted(db(), userId, run.id, index);
  return done;
}

/**
 * What happens to the email after its operations; returns where to go next
 * (the next older email). The run record is deleted: no email content is kept
 * beyond processing.
 */
export async function dispose(
  userId: string,
  messageId: string,
  disposition: Disposition,
): Promise<string> {
  let next: string;
  if (disposition === "read") {
    await markAsRead(userId, messageId);
    forgetMailbox(userId, messageId);
    const summary = await getMessageSummary(userId, messageId);
    const { olderId, newerId } = await getNavigation(userId, summary);
    const target = olderId ?? newerId;
    next = target ? messageHref(target) : "/";
  } else {
    next = await triage(userId, messageId, disposition, false);
  }
  deleteRuns(db(), userId, messageId);
  return next;
}
