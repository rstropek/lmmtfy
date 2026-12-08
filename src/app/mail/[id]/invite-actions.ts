"use server";

import { redirect } from "next/navigation";
import { forgetCalendar } from "@/lib/agent/calendar";
import { SignInRequiredError } from "@/lib/auth/msal";
import { getCurrentUser } from "@/lib/auth/session";
import { respondToEvent } from "@/lib/graph/calendar";
import {
  getImmutableMessageId,
  getMeetingRequest,
  isMeetingRequest,
} from "@/lib/graph/mail";
import { messageHref } from "@/lib/mail/href";
import { forgetMailbox } from "@/lib/mail/warm-cache";
import {
  canRespondToInvite,
  currentInviteResponse,
  INVITE_RESPONSES,
  type InviteResponse,
} from "@/lib/triage/invite";
import { completeTriage, DoneFolderMissingError } from "@/lib/triage/triage";

export type RsvpState = { error?: string; result?: string };

const inProgress = new Set<string>();

export async function rsvpAction(
  messageId: string,
  revision: { id: string; changeKey: string },
  _previous: RsvpState,
  formData: FormData,
): Promise<RsvpState> {
  const choice = formData.get("response");
  if (typeof choice !== "string" || !Object.hasOwn(INVITE_RESPONSES, choice)) {
    return { error: "Choose an RSVP response." };
  }
  const response = choice as InviteResponse;
  const decision = INVITE_RESPONSES[response];
  const returnTo = encodeURIComponent(messageHref(messageId));
  const user = await getCurrentUser();
  if (!user) redirect(`/?returnTo=${returnTo}`);

  const key = `${user.id}\n${revision.id}`;
  if (inProgress.has(key)) return { error: "An RSVP is already in progress." };
  inProgress.add(key);
  let next: string;
  try {
    const request = await getMeetingRequest(user.id, messageId);
    if (!isMeetingRequest(request) || !canRespondToInvite(request)) {
      return {
        error:
          "This invite can no longer be answered here. Open it in Outlook for the latest status.",
      };
    }
    const event = request.event;
    const alreadyResponded =
      currentInviteResponse(request)?.status === decision.status;
    if (
      event.id !== revision.id ||
      (!alreadyResponded && event.changeKey !== revision.changeKey)
    ) {
      return {
        error:
          "The invitation changed in Outlook. Reload it before responding.",
      };
    }
    // The RSVP can move the invite in Outlook and invalidate its original ID.
    const immutableId = await getImmutableMessageId(user.id, messageId);
    const sendResponse = event.responseRequested !== false;
    let result = `${decision.result} in Outlook.`;
    if (!alreadyResponded) {
      await respondToEvent(user.id, event.id, response, "", sendResponse);
      forgetCalendar(user.id);
      forgetMailbox(user.id, messageId);
      result = sendResponse
        ? `${decision.result}. RSVP sent to the organizer.`
        : `${decision.result}. Response saved to your calendar.`;
    }
    try {
      next = await completeTriage(
        user.id,
        { id: messageId, receivedDateTime: request.receivedDateTime },
        "done",
        immutableId,
      );
    } catch (error) {
      if (error instanceof DoneFolderMissingError)
        return { result, error: error.message };
      console.error("Could not file an answered invitation", error);
      return {
        result,
        error: "Could not file this invite. Use Read & Done to try again.",
      };
    }
  } catch (error) {
    if (error instanceof SignInRequiredError)
      redirect(`/api/auth/signin?returnTo=${returnTo}`);
    console.error("RSVP failed", error);
    return {
      error:
        "Could not confirm your RSVP in Outlook. Check the invitation before retrying.",
    };
  } finally {
    inProgress.delete(key);
  }
  redirect(next);
}
