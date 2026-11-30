import "server-only";
import type {
  AnalysisContext,
  ContextEmail,
  ContextEvent,
} from "@/lib/analysis/prompt";
import { readSenderNote } from "@/lib/analysis/store";
import { localDateTime } from "@/lib/analysis/time";
import type { CurrentUser } from "@/lib/auth/session";
import { TtlCache } from "@/lib/cache/ttl-cache";
import { db } from "@/lib/db";
import { type GraphEvent, listCalendarView } from "@/lib/graph/calendar";
import { type Message, searchParticipantMessages } from "@/lib/graph/mail";
import { bodyToText, normalizeWhitespace } from "@/lib/mail/text";

const HISTORY_COUNT = 5;
const CALENDAR_DAYS = 91;
const AGENDA_DAYS = 14;
const MAX_SENDER_EVENTS = 20;
const MAX_AGENDA = 60;

// ±3 months of calendar takes several seconds (paged, no attendee filter in
// Graph), so it is shared by all analyses for a few minutes.
const globalForCalendar = globalThis as unknown as {
  emailButlerCalendar?: TtlCache<GraphEvent[]>;
};
globalForCalendar.emailButlerCalendar ??= new TtlCache(30 * 60_000, 20);
const calendarCache = globalForCalendar.emailButlerCalendar;

function calendar(userId: string, timeZone: string): Promise<GraphEvent[]> {
  return calendarCache.get(`${userId}\n${timeZone}`, () => {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    return listCalendarView(
      userId,
      new Date(now - CALENDAR_DAYS * day),
      new Date(now + CALENDAR_DAYS * day),
      timeZone,
    );
  });
}

/** After creating/deleting events. */
export function forgetCalendar(userId: string): void {
  calendarCache.deleteWhere((k) => k.startsWith(`${userId}\n`));
}

const minute = (dateTime: string) => dateTime.slice(0, 16);

function toContextEvent(e: GraphEvent): ContextEvent {
  return {
    id: e.id,
    subject: e.subject,
    start: minute(e.start.dateTime),
    end: minute(e.end.dateTime),
    showAs: e.showAs,
    organizer: e.organizer?.emailAddress.address ?? "(unknown)",
    attendees: e.attendees.map((a) => a.emailAddress.address),
  };
}

function involves(e: GraphEvent, address: string): boolean {
  return [e.organizer, ...e.attendees].some(
    (p) => p?.emailAddress.address.toLowerCase() === address,
  );
}

/**
 * Deterministic, read-only collection of what the large model gets: previous
 * emails with the sender, shared calendar events, the user's agenda and notes.
 * Failing parts are reported in `problems` instead of failing the analysis.
 */
export async function gatherContext(
  user: CurrentUser,
  message: Message,
  timeZone: string,
): Promise<AnalysisContext> {
  const sender = message.from?.emailAddress.address.toLowerCase() ?? null;
  const addresses = (list: { emailAddress: { address: string } }[]) =>
    list.map((r) => r.emailAddress.address);
  const problems: string[] = [];
  const now = new Date();

  const [history, events] = await Promise.all([
    sender
      ? searchParticipantMessages(user.id, sender, HISTORY_COUNT + 3).catch(
          (e) => {
            problems.push(`Previous emails: ${String(e?.message ?? e)}`);
            return [];
          },
        )
      : [],
    calendar(user.id, timeZone).catch((e) => {
      problems.push(`Calendar: ${String(e?.message ?? e)}`);
      return [] as GraphEvent[];
    }),
  ]);

  const senderEmails: ContextEmail[] = history
    .filter((m) => m.id !== message.id)
    .slice(0, HISTORY_COUNT)
    .map((m) => ({
      receivedDateTime: m.receivedDateTime,
      from: m.from?.emailAddress.address ?? "(unknown)",
      to: addresses(m.toRecipients),
      subject: m.subject,
      text: normalizeWhitespace(m.body.content),
    }));

  const active = events.filter((e) => !e.isCancelled);
  const nowLocal = localDateTime(now, timeZone);
  const agendaEnd = localDateTime(
    new Date(now.getTime() + AGENDA_DAYS * 24 * 60 * 60 * 1000),
    timeZone,
  );

  return {
    gatheredAt: nowLocal,
    timeZone,
    me: { name: user.name, email: user.email },
    email: {
      receivedDateTime: message.receivedDateTime,
      from: message.from
        ? `${message.from.emailAddress.name} <${message.from.emailAddress.address}>`
        : "(unknown)",
      to: addresses(message.toRecipients),
      cc: addresses(message.ccRecipients),
      subject: message.subject,
      text: bodyToText(message.body),
    },
    senderNote: sender ? readSenderNote(db(), user.id, sender) : null,
    senderEmails,
    senderEvents: sender
      ? active
          .filter((e) => involves(e, sender))
          .slice(-MAX_SENDER_EVENTS)
          .map(toContextEvent)
      : [],
    agenda: active
      .filter(
        (e) =>
          e.showAs !== "free" &&
          minute(e.end.dateTime) > nowLocal &&
          minute(e.start.dateTime) < agendaEnd,
      )
      .slice(0, MAX_AGENDA)
      .map(({ id, subject, start, end, showAs }) => ({
        id,
        subject,
        start: minute(start.dateTime),
        end: minute(end.dateTime),
        showAs,
      })),
    problems,
  };
}
