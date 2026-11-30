/**
 * Pure helpers behind the research tools: short references for Graph ids,
 * event filtering and the conversion to the compact formats in `format.ts`.
 */
import type { FormattedEmail, FormattedEvent } from "@/lib/agent/format";
import type { GraphEvent } from "@/lib/graph/calendar";
import type { TextMessage } from "@/lib/graph/mail";
import { normalizeWhitespace } from "@/lib/mail/text";

/**
 * Graph ids are ~150 characters; the agent sees "m1", "e2" instead. The map
 * is also the allow-list for operations: an eventRef must come from here.
 */
export class RefRegistry {
  private readonly byRef = new Map<string, string>();
  private readonly byId = new Map<string, string>();

  constructor(entries: Record<string, string> = {}) {
    for (const [ref, id] of Object.entries(entries)) {
      this.byRef.set(ref, id);
      this.byId.set(`${ref[0]}:${id}`, ref);
    }
  }

  ref(kind: "m" | "e", id: string): string {
    const key = `${kind}:${id}`;
    let ref = this.byId.get(key);
    if (!ref) {
      const count = [...this.byRef.keys()].filter((r) => r[0] === kind).length;
      ref = `${kind}${count + 1}`;
      this.byRef.set(ref, id);
      this.byId.set(key, ref);
    }
    return ref;
  }

  resolve(ref: string): string | null {
    return this.byRef.get(ref) ?? null;
  }

  toJSON(): Record<string, string> {
    return Object.fromEntries(this.byRef);
  }
}

const address = (r?: { emailAddress: { name: string; address: string } }) =>
  r
    ? r.emailAddress.name && r.emailAddress.name !== r.emailAddress.address
      ? `${r.emailAddress.name} <${r.emailAddress.address}>`
      : r.emailAddress.address
    : "(unknown)";

export function toFormattedEmail(
  m: TextMessage,
  ref: string | null,
): FormattedEmail {
  return {
    ref,
    date: m.receivedDateTime,
    from: address(m.from),
    to: m.toRecipients.map((r) => r.emailAddress.address),
    cc: m.ccRecipients.map((r) => r.emailAddress.address),
    subject: m.subject,
    text: normalizeWhitespace(m.body.content),
  };
}

/** Every address in a message, lower-cased (for the known-recipients check). */
export function messageAddresses(m: {
  from?: { emailAddress: { address: string } };
  toRecipients: { emailAddress: { address: string } }[];
  ccRecipients: { emailAddress: { address: string } }[];
}): string[] {
  return [m.from, ...m.toRecipients, ...m.ccRecipients]
    .filter((r) => r !== undefined)
    .map((r) => r.emailAddress.address.toLowerCase());
}

export function eventAddresses(e: GraphEvent): string[] {
  return [e.organizer, ...e.attendees]
    .filter((p) => p !== undefined)
    .map((p) => p.emailAddress.address.toLowerCase());
}

export function toFormattedEvent(e: GraphEvent, ref: string): FormattedEvent {
  return {
    ref,
    subject: e.subject,
    start: e.start.dateTime.slice(0, 16),
    end: e.end.dateTime.slice(0, 16),
    isAllDay: e.isAllDay,
    showAs: e.showAs,
    location: e.location?.displayName || null,
    organizer: e.isOrganizer
      ? "me"
      : (e.organizer?.emailAddress.address ?? null),
    attendees: e.attendees.map((a) => a.emailAddress.address),
    response: e.isOrganizer
      ? "organizer"
      : (e.responseStatus?.response ?? null),
  };
}

export type EventFilter = {
  /** Local date-times (YYYY-MM-DDTHH:mm) in the calendar's time zone. */
  from: string;
  to: string;
  people: string[];
  text: string | null;
};

/** Events overlapping the window, involving any of `people`, matching `text`. */
export function filterEvents(
  events: GraphEvent[],
  filter: EventFilter,
): GraphEvent[] {
  const people = filter.people.map((p) => p.toLowerCase());
  const text = filter.text?.toLowerCase() ?? null;
  return events.filter((e) => {
    if (e.isCancelled) return false;
    if (e.end.dateTime.slice(0, 16) <= filter.from) return false;
    if (e.start.dateTime.slice(0, 16) >= filter.to) return false;
    if (
      people.length > 0 &&
      !eventAddresses(e).some((a) => people.some((p) => a.includes(p)))
    ) {
      return false;
    }
    if (
      text &&
      !`${e.subject ?? ""} ${e.location?.displayName ?? ""}`
        .toLowerCase()
        .includes(text)
    ) {
      return false;
    }
    return true;
  });
}

/** The user's busy blocks (not free, not cancelled, not declined). */
export function busyEvents(events: GraphEvent[], from: string, to: string) {
  return filterEvents(events, { from, to, people: [], text: null }).filter(
    (e) => e.showAs !== "free" && e.responseStatus?.response !== "declined",
  );
}
