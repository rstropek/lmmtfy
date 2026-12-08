import { Suspense } from "react";
import { rsvpAction } from "@/app/mail/[id]/invite-actions";
import { LocalTime } from "@/components/local-time";
import { RsvpForm } from "@/components/rsvp-form";
import {
  getMeetingRequest,
  isMeetingRequest,
  type MeetingEvent,
  type Message,
} from "@/lib/graph/mail";
import { assessInvite } from "@/lib/triage/assess-invite";
import {
  canRespondToInvite,
  currentInviteResponse,
  inviteWindow,
} from "@/lib/triage/invite";

const verdicts = {
  noConflict: { label: "No conflict", color: "text-accent" },
  clearConflict: {
    label: "Clear conflict",
    color: "text-red-700 dark:text-red-300",
  },
  unsure: { label: "Unsure", color: "text-amber-800 dark:text-amber-300" },
};

export async function InvitePanel({
  userId,
  message,
}: {
  userId: string;
  message: Message;
}) {
  const request = await getMeetingRequest(userId, message.id).catch((error) => {
    console.error("Meeting request lookup failed", error);
    return null;
  });
  const event = request?.event;
  const current = request ? currentInviteResponse(request) : null;
  const unavailable = !request || !isMeetingRequest(request) || !event;
  const inactive = unavailable || request.isOutOfDate || event.isCancelled;
  const window = !inactive && event ? inviteWindow(event) : null;
  return (
    <section
      aria-label="Calendar invitation"
      className="space-y-3 border-b border-border bg-surface px-4 py-3"
    >
      <h2 className="text-sm font-semibold">Calendar invitation</h2>
      {window && event?.type !== "seriesMaster" && !event?.isAllDay ? (
        <p className="text-sm">
          <LocalTime iso={new Date(window.start).toISOString()} /> –{" "}
          <LocalTime iso={new Date(window.end).toISOString()} />
        </p>
      ) : null}
      {!inactive && event.location?.displayName ? (
        <p className="text-sm">{event.location.displayName}</p>
      ) : null}
      {inactive ? (
        <p role="status" className="text-sm">
          {unavailable
            ? "Unsure. The linked Outlook event is unavailable."
            : event.isCancelled
              ? "This meeting was cancelled."
              : "A newer request superseded this invitation."}
        </p>
      ) : (
        <Suspense
          fallback={
            <p role="status" className="text-sm text-muted">
              Checking your calendar…
            </p>
          }
        >
          <Verdict userId={userId} message={message} event={event} />
        </Suspense>
      )}
      {!inactive && current ? (
        <p className="text-sm text-muted">Current RSVP · {current.result}</p>
      ) : null}
      {request && !inactive && canRespondToInvite(request) ? (
        <RsvpForm
          key={message.id}
          action={rsvpAction.bind(null, message.id, {
            id: event.id,
            changeKey: event.changeKey,
          })}
          current={current?.status ?? null}
          series={event.type === "seriesMaster"}
          sendResponse={event.responseRequested !== false}
        />
      ) : (
        <a
          href={message.webLink}
          className="inline-block text-sm text-accent underline"
        >
          Open in Outlook
        </a>
      )}
    </section>
  );
}

async function Verdict({
  userId,
  message,
  event,
}: {
  userId: string;
  message: Message;
  event: MeetingEvent;
}) {
  const { verdict, notes, replacementHold } = await assessInvite(
    userId,
    message,
    event,
  );
  const style = verdicts[verdict];
  return (
    <div className="space-y-2">
      <div role="status" className="space-y-1">
        <p className={`text-sm font-semibold ${style.color}`}>{style.label}</p>
        <p className="max-w-prose text-sm break-words">{notes}</p>
      </div>
      {replacementHold ? (
        <p className="max-w-prose text-sm break-words">
          This invite appears to replace your calendar hold{" "}
          <strong>{replacementHold.subject}</strong>. Consider removing the hold
          after you accept.
          {replacementHold.webLink?.startsWith("https://") ? (
            <>
              {" "}
              <a
                href={replacementHold.webLink}
                target="_blank"
                rel="noreferrer"
                className="text-accent underline"
              >
                View hold in Outlook
              </a>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
