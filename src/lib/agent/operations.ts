/**
 * Operations the agent proposes and the user executes (after editing). Pure:
 * the same schema validates the model's proposal and the user's edited form.
 */
import { z } from "zod";

export const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const localDateTime = z
  .string()
  .regex(LOCAL_DATE_TIME)
  .describe("Local date-time in the user's time zone, YYYY-MM-DDTHH:mm");
const addresses = z.array(z.email());
const mode = z
  .enum(["send", "draft"])
  .describe("send (default) or draft = save to Drafts for the user to finish");
const text = z
  .string()
  .describe("Complete plain-text message incl. greeting and sign-off");
const eventRef = z
  .string()
  .regex(/^e\d+$/)
  .describe("Reference of an event from your tool results, e.g. e3");
export const SHOW_AS = ["busy", "tentative", "free", "oof"] as const;

const base = {
  title: z
    .string()
    .min(1)
    .describe("One line the user sees first, e.g. 'Accept the meeting'"),
  reason: z
    .string()
    .describe("One sentence: why, incl. any assumption you made"),
  preselect: z
    .boolean()
    .describe(
      "true if the user most likely wants it; of alternatives (accept vs. decline) only one",
    ),
};

export const operationSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.enum(["reply", "replyAll"]),
    ...base,
    text: text.min(1),
    mode,
  }),
  z.object({
    kind: z.literal("forward"),
    ...base,
    to: addresses.min(1),
    cc: addresses,
    text: text.describe(
      "Note above the forwarded email; the recipient lacks the user's context",
    ),
    mode,
  }),
  z.object({
    kind: z.literal("sendEmail"),
    ...base,
    to: addresses.min(1),
    cc: addresses,
    subject: z.string().min(1),
    text: text.min(1),
    mode,
  }),
  z.object({
    kind: z.literal("createEvent"),
    ...base,
    subject: z.string().min(1),
    start: localDateTime,
    end: localDateTime,
    showAs: z.enum(SHOW_AS),
    location: z.string().nullable(),
    attendees: addresses.describe("Addresses to invite; empty = private"),
    body: z.string().describe("Short description; may be empty"),
    isOnlineMeeting: z.boolean().describe("Add a Teams meeting link"),
  }),
  z.object({
    kind: z.literal("updateEvent"),
    ...base,
    eventRef,
    subject: z.string().min(1).nullable().describe("null = unchanged"),
    start: localDateTime.nullable().describe("null = unchanged"),
    end: localDateTime.nullable().describe("null = unchanged"),
    location: z.string().nullable().describe("null = unchanged"),
    showAs: z.enum(SHOW_AS).nullable().describe("null = unchanged"),
  }),
  z.object({
    kind: z.literal("deleteEvent"),
    ...base,
    eventRef,
    comment: z
      .string()
      .nullable()
      .describe(
        "Cancellation note to attendees if the user organizes it; otherwise null",
      ),
  }),
  z.object({
    kind: z.literal("respondToEvent"),
    ...base,
    eventRef,
    response: z.enum(["accept", "tentative", "decline"]),
    comment: z.string().nullable(),
    sendResponse: z.boolean().describe("Notify the organizer (usually true)"),
  }),
]);

export type Operation = z.infer<typeof operationSchema>;
export type OperationKind = Operation["kind"];

export const proposalSchema = z.object({
  summary: z
    .string()
    .describe(
      "2-4 sentences, self-contained: what the email is about, what is expected, and assumptions you made",
    ),
  operations: z
    .array(operationSchema)
    .describe(
      "The operations the user most likely wants, most likely first; empty if nothing is to do",
    ),
});
export type Proposal = z.infer<typeof proposalSchema>;

export const DISPOSITIONS = ["done", "trash", "read"] as const;
export type Disposition = (typeof DISPOSITIONS)[number];

/** Checks beyond the schema that the model and the edit form can both get wrong. */
export function operationProblem(op: Operation): string | null {
  if (op.kind === "createEvent" && op.end <= op.start) {
    return "The end must be after the start.";
  }
  if (
    op.kind === "updateEvent" &&
    op.start !== null &&
    op.end !== null &&
    op.end <= op.start
  ) {
    return "The end must be after the start.";
  }
  return null;
}

export function recipientsOf(op: Operation): string[] {
  switch (op.kind) {
    case "forward":
    case "sendEmail":
      return [...op.to, ...op.cc];
    case "createEvent":
      return op.attendees;
    default:
      return [];
  }
}

/**
 * Recipients that never appeared in the email or the research: a prompt
 * injection could try to steer an email to a stranger, so the UI flags them.
 */
export function unknownRecipients(
  op: Operation,
  knownAddresses: readonly string[],
): string[] {
  const known = new Set(knownAddresses.map((a) => a.toLowerCase()));
  return recipientsOf(op).filter((a) => !known.has(a.toLowerCase()));
}

export function eventRefOf(op: Operation): string | null {
  return op.kind === "updateEvent" ||
    op.kind === "deleteEvent" ||
    op.kind === "respondToEvent"
    ? op.eventRef
    : null;
}

/** Problems the model can fix itself: unknown event references, invalid times. */
export function proposalProblems(
  proposal: Proposal,
  resolve: (ref: string) => string | null,
): string[] {
  const problems: string[] = [];
  proposal.operations.forEach((op, i) => {
    const ref = eventRefOf(op);
    if (ref && !resolve(ref)) {
      problems.push(
        `Operation ${i + 1}: unknown event ${ref}; use a reference from search_calendar or get_free_busy.`,
      );
    }
    const problem = operationProblem(op);
    if (problem) problems.push(`Operation ${i + 1}: ${problem}`);
  });
  return problems;
}
