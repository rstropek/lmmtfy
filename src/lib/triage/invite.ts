import type { GraphEvent } from "@/lib/graph/calendar";
import type { MeetingEvent, MeetingRequest } from "@/lib/graph/mail";

export const INVITE_RESPONSES = {
  accept: { label: "Accept", status: "accepted", result: "Accepted" },
  tentative: {
    label: "Tentative",
    status: "tentativelyAccepted",
    result: "Tentatively accepted",
  },
  decline: { label: "Decline", status: "declined", result: "Declined" },
} as const;

export type InviteResponse = keyof typeof INVITE_RESPONSES;

export type InviteAssessment = {
  verdict: "noConflict" | "clearConflict" | "unsure";
  notes: string;
  replacementHold?: {
    subject: string;
    webLink?: string;
  };
};

export function currentInviteResponse(request: MeetingRequest) {
  const status = request.event?.responseStatus;
  // Outlook can retain the previous acceptance after a new invitation arrives.
  if (
    !status?.time ||
    !(Date.parse(status.time) >= Date.parse(request.sentDateTime))
  ) {
    return null;
  }
  return (
    Object.values(INVITE_RESPONSES).find(
      ({ status: value }) => value === status.response,
    ) ?? null
  );
}

export function canRespondToInvite(
  request: MeetingRequest,
): request is MeetingRequest & { event: MeetingEvent } {
  const event = request.event;
  return Boolean(
    event?.id &&
      event.changeKey &&
      !request.isOutOfDate &&
      !event.isCancelled &&
      !event.isOrganizer,
  );
}

const MINUTE_MS = 60_000;
const WINDOW_MS = 12 * 60 * MINUTE_MS;

function utcTime({ dateTime, timeZone }: GraphEvent["start"]): number {
  // The Graph calls for this feature ask for UTC, including for all-day events.
  return timeZone === "UTC"
    ? Date.parse(`${dateTime.replace(/Z$/, "")}Z`)
    : NaN;
}

export function inviteWindow(event: GraphEvent) {
  const start = utcTime(event.start);
  const end = utcTime(event.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return null;
  }
  return {
    start,
    end,
    from: new Date(start - WINDOW_MS),
    to: new Date(end + WINDOW_MS),
  };
}

export function calendarContext(
  invite: GraphEvent,
  events: GraphEvent[],
  inviteReceivedAt: string,
) {
  const window = inviteWindow(invite);
  if (!window) return null;
  const received = Date.parse(inviteReceivedAt);
  let incomplete = false;
  const appointments = events.flatMap((event, index) => {
    const response = event.responseStatus?.response;
    if (
      event.id === invite.id ||
      event.isCancelled ||
      response === "declined" ||
      event.showAs === "free" ||
      event.showAs === "workingElsewhere"
    )
      return [];

    const start = utcTime(event.start);
    const end = utcTime(event.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      incomplete = true;
      return [];
    }
    if (start >= window.to.getTime() || end <= window.from.getTime()) return [];

    const relation =
      end <= window.start
        ? "before"
        : start >= window.end
          ? "after"
          : "overlap";
    const minutes =
      relation === "overlap"
        ? Math.min(window.end, end) - Math.max(window.start, start)
        : relation === "before"
          ? window.start - end
          : start - window.end;
    const confirmed =
      (event.showAs === "busy" || event.showAs === "oof") &&
      !["none", "notResponded", "tentativelyAccepted"].includes(response ?? "");
    // Only earlier, attendee-free appointments owned by the user can be replaced.
    const possibleHold =
      relation === "overlap" &&
      !invite.isAllDay &&
      !event.isAllDay &&
      event.type === "singleInstance" &&
      event.isOrganizer &&
      event.attendees?.length === 0 &&
      event.showAs !== "oof" &&
      Date.parse(event.createdDateTime ?? "") < received;
    return [
      {
        ref: index + 1,
        subject: event.subject?.slice(0, 250) || "Untitled appointment",
        startUtc: new Date(start).toISOString(),
        endUtc: new Date(end).toISOString(),
        relation,
        minutes: Math.floor(minutes / MINUTE_MS),
        confirmed,
        possibleHold,
        showAs: event.showAs,
        location: event.location ?? null,
        onlineMeeting: event.isOnlineMeeting ?? null,
        allDay: event.isAllDay,
      },
    ];
  });
  return { appointments, incomplete };
}
