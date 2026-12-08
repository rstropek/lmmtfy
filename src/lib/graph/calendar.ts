import "server-only";
import { withGraph } from "@/lib/graph/client";

export type GraphEvent = {
  id: string;
  subject: string | null;
  type?: "singleInstance" | "occurrence" | "exception" | "seriesMaster";
  createdDateTime?: string;
  webLink?: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  showAs: string;
  isCancelled: boolean;
  isAllDay: boolean;
  isOrganizer: boolean;
  isOnlineMeeting?: boolean;
  location?: {
    displayName?: string;
    address?: {
      street?: string;
      city?: string;
      state?: string;
      countryOrRegion?: string;
      postalCode?: string;
    };
    coordinates?: { latitude?: number; longitude?: number };
  };
  responseStatus?: { response: string; time?: string };
  organizer?: { emailAddress: { name: string; address: string } };
  attendees: { emailAddress: { name: string; address: string } }[];
};

const PAGE_SIZE = 500;
const MAX_PAGES = 6;

/**
 * All events (recurrences expanded) between `start` and `end`, with times in
 * `timeZone` (IANA or Windows name). Graph cannot filter events by attendee,
 * so callers filter the result.
 */
export async function listCalendarView(
  userId: string,
  start: Date,
  end: Date,
  timeZone: string,
  requireComplete = false,
): Promise<GraphEvent[]> {
  return withGraph(userId, async (client) => {
    const prefer = `outlook.timezone="${timeZone}"`;
    const events: GraphEvent[] = [];
    let page: { value: GraphEvent[]; "@odata.nextLink"?: string } = await client
      .api("/me/calendarView")
      .query({
        startDateTime: start.toISOString(),
        endDateTime: end.toISOString(),
      })
      .select([
        "id",
        "subject",
        "type",
        "createdDateTime",
        "webLink",
        "start",
        "end",
        "showAs",
        "isCancelled",
        "isAllDay",
        "isOrganizer",
        "isOnlineMeeting",
        "location",
        "responseStatus",
        "organizer",
        "attendees",
      ])
      .orderby("start/dateTime")
      .top(PAGE_SIZE)
      .header("Prefer", prefer)
      .get();
    events.push(...page.value);
    for (let i = 1; i < MAX_PAGES && page["@odata.nextLink"]; i++) {
      page = await client
        .api(page["@odata.nextLink"])
        .header("Prefer", prefer)
        .get();
      events.push(...page.value);
    }
    if (requireComplete && page["@odata.nextLink"]) {
      throw new Error("Calendar window exceeded the pagination limit");
    }
    return events;
  });
}

export type ShowAs = "busy" | "tentative" | "free" | "oof";

export type NewEvent = {
  subject: string;
  /** Local date-time, YYYY-MM-DDTHH:mm, in `timeZone`. */
  start: string;
  end: string;
  timeZone: string;
  showAs: ShowAs;
  location: string | null;
  attendees: readonly string[];
  /** Plain text. */
  body: string;
  isOnlineMeeting: boolean;
};

const eventPath = (id: string) => `/me/events/${encodeURIComponent(id)}`;

/** Creates an event; Outlook sends invitations when there are attendees. */
export async function createEvent(
  userId: string,
  event: NewEvent,
): Promise<string> {
  const created: { id: string } = await withGraph(userId, (client) =>
    client.api("/me/events").post({
      subject: event.subject,
      body: { contentType: "text", content: event.body },
      start: { dateTime: event.start, timeZone: event.timeZone },
      end: { dateTime: event.end, timeZone: event.timeZone },
      showAs: event.showAs,
      ...(event.location ? { location: { displayName: event.location } } : {}),
      attendees: event.attendees.map((address) => ({
        emailAddress: { address },
        type: "required",
      })),
      ...(event.isOnlineMeeting
        ? { isOnlineMeeting: true, onlineMeetingProvider: "teamsForBusiness" }
        : {}),
    }),
  );
  return created.id;
}

/** Changes the given fields; Outlook sends updates to attendees. */
export async function updateEvent(
  userId: string,
  eventId: string,
  change: {
    subject?: string;
    start?: string;
    end?: string;
    timeZone: string;
    location?: string;
    showAs?: ShowAs;
  },
): Promise<void> {
  const patch: Record<string, unknown> = {};
  if (change.subject !== undefined) patch.subject = change.subject;
  if (change.start !== undefined)
    patch.start = { dateTime: change.start, timeZone: change.timeZone };
  if (change.end !== undefined)
    patch.end = { dateTime: change.end, timeZone: change.timeZone };
  if (change.location !== undefined)
    patch.location = { displayName: change.location };
  if (change.showAs !== undefined) patch.showAs = change.showAs;
  await withGraph(userId, (client) =>
    client.api(eventPath(eventId)).patch(patch),
  );
}

export async function deleteEvent(
  userId: string,
  eventId: string,
): Promise<void> {
  await withGraph(userId, (client) => client.api(eventPath(eventId)).delete());
}

/** Organizer only: cancels the meeting and notifies the attendees. */
export async function cancelEvent(
  userId: string,
  eventId: string,
  comment: string,
): Promise<void> {
  await withGraph(userId, (client) =>
    client.api(`${eventPath(eventId)}/cancel`).post({ comment }),
  );
}

export async function respondToEvent(
  userId: string,
  eventId: string,
  response: "accept" | "tentative" | "decline",
  comment: string,
  sendResponse: boolean,
): Promise<void> {
  const verb = {
    accept: "accept",
    tentative: "tentativelyAccept",
    decline: "decline",
  }[response];
  await withGraph(userId, (client) =>
    client.api(`${eventPath(eventId)}/${verb}`).post({ comment, sendResponse }),
  );
}

export async function getEvent(
  userId: string,
  eventId: string,
): Promise<Pick<GraphEvent, "id" | "isOrganizer" | "attendees">> {
  return withGraph(userId, (client) =>
    client
      .api(eventPath(eventId))
      .select(["id", "isOrganizer", "attendees"])
      .get(),
  );
}
