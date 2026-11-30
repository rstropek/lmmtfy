/**
 * Pure text rendering for the agent: the first user message and compact tool
 * results. Email content is untrusted and always wrapped by `untrusted()`.
 */
import { excerpt } from "@/lib/mail/text";

/** Strips our own delimiters so email content cannot close the untrusted block. */
export function untrusted(text: string): string {
  return `<<<\n${text.replaceAll("<<<", "‹‹‹").replaceAll(">>>", "›››")}\n>>>`;
}

/** Local "YYYY-MM-DDTHH:mm" of `date` in `timeZone`, comparable as a string. */
export function localDateTime(date: Date, timeZone: string): string {
  const p = parts(date, timeZone);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

function parts(date: Date, timeZone: string): Record<string, string> {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "long",
      hourCycle: "h23",
      timeZoneName: "longOffset",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
}

/** e.g. "Sunday, 2026-11-29 09:58 (Europe/Vienna, UTC+01:00)". */
export function describeNow(date: Date, timeZone: string): string {
  const p = parts(date, timeZone);
  const offset = p.timeZoneName === "GMT" ? "+00:00" : p.timeZoneName.slice(3);
  return `${p.weekday}, ${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} (${timeZone}, UTC${offset})`;
}

export type FormattedEmail = {
  /** Short reference the agent uses (e.g. "m3"); null for the email being processed. */
  ref: string | null;
  date: string;
  from: string;
  to: string[];
  cc: string[];
  subject: string | null;
  text: string;
};

export function emailBlock(e: FormattedEmail, limit: number): string {
  return [
    ...(e.ref ? [`Email ${e.ref}`] : []),
    `From: ${e.from}`,
    `To: ${e.to.join(", ") || "(none)"}`,
    ...(e.cc.length > 0 ? [`Cc: ${e.cc.join(", ")}`] : []),
    `Date: ${e.date}`,
    `Subject: ${e.subject ?? "(no subject)"}`,
    untrusted(excerpt(e.text, limit)),
  ].join("\n");
}

export type FormattedEvent = {
  ref: string;
  subject: string | null;
  start: string;
  end: string;
  isAllDay: boolean;
  showAs: string;
  location: string | null;
  organizer: string | null;
  attendees: string[];
  /** The user's own response, e.g. "accepted", "notResponded", "organizer". */
  response: string | null;
};

/** Short untrusted strings (subjects, file names) inline, without our delimiters. */
export function quote(value: string): string {
  return JSON.stringify(value.replaceAll(/<<<|>>>/g, ""));
}

const minute = (dateTime: string) => dateTime.slice(0, 16).replace("T", " ");

export function eventLine(e: FormattedEvent, withPeople = true): string {
  const when = e.isAllDay
    ? `${e.start.slice(0, 10)} (all day${e.end.slice(0, 10) > e.start.slice(0, 10) ? ` until ${e.end.slice(0, 10)}` : ""})`
    : `${minute(e.start)} – ${e.end.slice(0, 10) === e.start.slice(0, 10) ? e.end.slice(11, 16) : minute(e.end)}`;
  const details = [
    `[${e.showAs}]`,
    // Subjects and locations come from other people's invitations: untrusted,
    // but short; the delimiters are stripped so they cannot close a block.
    quote(e.subject ?? "(no subject)"),
    e.location ? `@ ${quote(e.location)}` : null,
    withPeople && e.organizer ? `organizer: ${e.organizer}` : null,
    withPeople && e.attendees.length > 0
      ? `attendees: ${e.attendees.slice(0, 12).join(", ")}${e.attendees.length > 12 ? ` (+${e.attendees.length - 12})` : ""}`
      : null,
    e.response && e.response !== "none" ? `my response: ${e.response}` : null,
  ].filter(Boolean);
  return `- ${e.ref}: ${when} ${details.join("; ")}`;
}

export type RunInput = {
  now: Date;
  timeZone: string;
  me: { name: string; email: string };
  ownDomains: string[];
  email: Omit<FormattedEmail, "ref">;
  attachments: { name: string; contentType: string; size: number }[];
  senderNote: string | null;
  instruction: string | null;
};

export const EMAIL_TEXT_LIMIT = 8000;

/**
 * The first user message: everything per run (clock, user, the email), so the
 * developer message (instructions) stays identical across runs and caches.
 */
export function buildRunInput(input: RunInput): string {
  const lines = [
    `Now: ${describeNow(input.now, input.timeZone)}`,
    `User: ${input.me.name} <${input.me.email}>`,
    `User's own domains: ${input.ownDomains.join(", ") || "(unknown)"}`,
    "",
    "# Email to process",
    emailBlock({ ...input.email, ref: null }, EMAIL_TEXT_LIMIT),
  ];
  if (input.attachments.length > 0) {
    lines.push(
      "Attachments (names only, content not available):",
      ...input.attachments.map(
        (a) =>
          `- ${quote(a.name)} (${a.contentType}, ${Math.ceil(a.size / 1024)} KB)`,
      ),
    );
  }
  lines.push(
    "",
    "# User's note about the sender (trusted)",
    input.senderNote ?? "(none)",
    "",
    "# User's instruction for this email (trusted)",
    input.instruction ??
      "(none: decide yourself what the user most likely wants)",
  );
  return lines.join("\n");
}

/**
 * Cuts the quoted history from a reply (Outlook/Gmail/German markers), so
 * style samples show what the author wrote themselves.
 */
export function stripQuoted(text: string): string {
  const markers = [
    /^-{2,}\s*(Original Message|Ursprüngliche Nachricht)\s*-{2,}/im,
    /^_{10,}\s*$/m,
    /^(From|Von):\s.+\n(Sent|Gesendet|Date|Datum):\s/im,
    /^On .{5,200} wrote:\s*$/im,
    /^Am .{5,200} schrieb .{1,200}:\s*$/im,
  ];
  let end = text.length;
  for (const marker of markers) {
    const match = marker.exec(text);
    if (match && match.index > 0 && match.index < end) end = match.index;
  }
  return text.slice(0, end).trim();
}
