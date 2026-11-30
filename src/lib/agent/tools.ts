import "server-only";
import type { RequestContext } from "@mastra/core/request-context";
import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { eventsBetween } from "@/lib/agent/calendar";
import { emailBlock, eventLine, stripQuoted } from "@/lib/agent/format";
import { proposalProblems, proposalSchema } from "@/lib/agent/operations";
import {
  busyEvents,
  eventAddresses,
  filterEvents,
  messageAddresses,
  type RefRegistry,
  toFormattedEmail,
  toFormattedEvent,
} from "@/lib/agent/research";
import { SignInRequiredError } from "@/lib/auth/msal";
import type { GraphEvent } from "@/lib/graph/calendar";
import {
  getTextMessage,
  searchMessages,
  type TextMessage,
} from "@/lib/graph/mail";

/** What the tools know about the run; never taken from the model. */
export type RunContext = {
  userId: string;
  timeZone: string;
  messageId: string;
  conversationId: string;
  refs: RefRegistry;
  /** Lower-cased addresses seen in the email and the research. */
  addresses: Set<string>;
  /** eventRef → one-line description, for the operation forms. */
  events: Map<string, string>;
};

export const RUN_CONTEXT_KEY = "emailButlerRun";

function run(requestContext: RequestContext | undefined): RunContext {
  const value = requestContext?.get(RUN_CONTEXT_KEY) as RunContext | undefined;
  if (!value) throw new Error("Missing run context");
  return value;
}

/** Tool errors go back to the model as text; a lost sign-in ends the run. */
async function safely(work: () => Promise<string>): Promise<string> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof SignInRequiredError) throw e;
    return `Error: ${e instanceof Error ? e.message : String(e)}`;
  }
}

const SEARCH_EXCERPT = 1200;
const EMAIL_EXCERPT = 8000;
const STYLE_EXCERPT = 1500;
const MAX_EVENTS = 40;
const MAX_BUSY = 80;
const MAX_WINDOW_DAYS = 366;

function listEmails(ctx: RunContext, messages: TextMessage[], limit: number) {
  const found = messages.filter((m) => m.id !== ctx.messageId).slice(0, limit);
  for (const m of found) {
    for (const a of messageAddresses(m)) ctx.addresses.add(a);
  }
  return found;
}

const searchEmails = createTool({
  id: "search_emails",
  description:
    "Find related emails in all folders incl. Sent Items, newest first: the thread of the email being processed, emails with a person, or a free-text/KQL search (e.g. 'subject:invoice', 'project X'). Returns excerpts; use get_email for the full text.",
  inputSchema: z.object({
    sameThread: z
      .boolean()
      .describe(
        "true = the conversation of the email being processed (ignores the other fields)",
      ),
    participant: z
      .string()
      .nullable()
      .describe("Email address that sent or received the emails"),
    query: z
      .string()
      .nullable()
      .describe("Free text or KQL (subject:, from:, to:, hasattachments:)"),
    sentOnly: z.boolean().describe("Only emails the user sent"),
    limit: z.number().int().min(1).max(10),
  }),
  execute: async (input, { requestContext }) =>
    safely(async () => {
      const ctx = run(requestContext);
      let messages: TextMessage[];
      if (input.sameThread) {
        messages = await searchMessages(ctx.userId, {
          conversationId: ctx.conversationId,
          top: input.limit + 1,
        });
      } else {
        const terms = [
          input.participant
            ? `participants:${input.participant.replaceAll(/\s/g, "")}`
            : null,
          input.query?.trim() || null,
        ].filter((t) => t !== null);
        if (terms.length === 0) {
          return "Error: give a participant or a query (or sameThread: true).";
        }
        messages = await searchMessages(ctx.userId, {
          search: terms.join(" "),
          folder: input.sentOnly ? "sentitems" : undefined,
          top: input.limit + 1,
        });
      }
      const found = listEmails(ctx, messages, input.limit);
      if (found.length === 0) return "No emails found.";
      return [
        `Found ${found.length} email${found.length === 1 ? "" : "s"} (newest first):`,
        ...found.map((m) =>
          emailBlock(
            toFormattedEmail(m, ctx.refs.ref("m", m.id)),
            SEARCH_EXCERPT,
          ),
        ),
      ].join("\n\n");
    }),
});

const getEmail = createTool({
  id: "get_email",
  description: "The full text of an email found by search_emails.",
  inputSchema: z.object({
    ref: z.string().describe("Reference from search_emails, e.g. m2"),
  }),
  execute: async ({ ref }, { requestContext }) =>
    safely(async () => {
      const ctx = run(requestContext);
      const id = ref.startsWith("m") ? ctx.refs.resolve(ref) : null;
      if (!id) return `Error: unknown email reference ${ref}.`;
      const m = await getTextMessage(ctx.userId, id);
      for (const a of messageAddresses(m)) ctx.addresses.add(a);
      return emailBlock(toFormattedEmail(m, ref), EMAIL_EXCERPT);
    }),
});

const getSentStyleSamples = createTool({
  id: "get_sent_style_samples",
  description:
    "The last emails the user wrote to a person (quoted history removed), to match language, formality, tone, greeting and sign-off. If there are none, the last emails from that person.",
  inputSchema: z.object({ address: z.email() }),
  execute: async ({ address }, { requestContext }) =>
    safely(async () => {
      const ctx = run(requestContext);
      const clean = address.replaceAll(/\s/g, "");
      const sent = await searchMessages(ctx.userId, {
        search: `to:${clean}`,
        folder: "sentitems",
        top: 5,
      });
      const samples =
        sent.length > 0
          ? sent
          : await searchMessages(ctx.userId, {
              search: `from:${clean}`,
              top: 5,
            });
      if (samples.length === 0) {
        return `No emails to or from ${clean}.`;
      }
      const heading =
        sent.length > 0
          ? `Last ${sent.length} emails the user sent to ${clean}:`
          : `The user never wrote to ${clean}; last ${samples.length} emails from them:`;
      return [
        heading,
        ...samples.map((m) => {
          const formatted = toFormattedEmail(m, ctx.refs.ref("m", m.id));
          return emailBlock(
            { ...formatted, text: stripQuoted(formatted.text) },
            STYLE_EXCERPT,
          );
        }),
      ].join("\n\n");
    }),
});

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;
const windowSchema = {
  from: z
    .string()
    .regex(LOCAL_DATE)
    .describe("Local start, YYYY-MM-DD or YYYY-MM-DDTHH:mm"),
  to: z
    .string()
    .regex(LOCAL_DATE)
    .describe("Local end (exclusive), YYYY-MM-DD or YYYY-MM-DDTHH:mm"),
};

const asLocal = (value: string) =>
  value.length === 10 ? `${value}T00:00` : value;

/** Loads the events of a local window (padded by a day for time zones). */
async function loadWindow(
  ctx: RunContext,
  from: string,
  to: string,
): Promise<GraphEvent[] | string> {
  const start = new Date(`${from}Z`);
  const end = new Date(`${to}Z`);
  if (!(end > start)) return "Error: 'to' must be after 'from'.";
  if (end.getTime() - start.getTime() > MAX_WINDOW_DAYS * 86_400_000) {
    return `Error: the window is limited to ${MAX_WINDOW_DAYS} days.`;
  }
  const day = 86_400_000;
  return eventsBetween(
    ctx.userId,
    ctx.timeZone,
    new Date(start.getTime() - day),
    new Date(end.getTime() + day),
  );
}

function describeEvents(ctx: RunContext, events: GraphEvent[], people = true) {
  return events.map((e) => {
    for (const a of eventAddresses(e)) ctx.addresses.add(a);
    const ref = ctx.refs.ref("e", e.id);
    const line = eventLine(toFormattedEvent(e, ref), people);
    ctx.events.set(ref, line.slice(2 + ref.length + 2));
    return line;
  });
}

const searchCalendar = createTool({
  id: "search_calendar",
  description:
    "Events of the user's calendar in a time window (local time), optionally only those involving given people (organizer or attendee) or matching a text in subject/location. Each event has a reference (e1, …) for operations.",
  inputSchema: z.object({
    ...windowSchema,
    people: z
      .array(z.string())
      .describe("Email addresses or domains; empty = everyone"),
    text: z.string().nullable(),
  }),
  execute: async (input, { requestContext }) =>
    safely(async () => {
      const ctx = run(requestContext);
      const from = asLocal(input.from);
      const to = asLocal(input.to);
      const events = await loadWindow(ctx, from, to);
      if (typeof events === "string") return events;
      const found = filterEvents(events, {
        from,
        to,
        people: input.people,
        text: input.text,
      });
      if (found.length === 0) return "No events found.";
      const shown = found.slice(0, MAX_EVENTS);
      return [
        `Found ${found.length} event${found.length === 1 ? "" : "s"}${found.length > shown.length ? ` (first ${shown.length} shown; narrow the search)` : ""}, local times (${ctx.timeZone}):`,
        ...describeEvents(ctx, shown),
      ].join("\n");
    }),
});

const getFreeBusy = createTool({
  id: "get_free_busy",
  description:
    "The user's busy times in a window (local time), to propose slots without conflicts. Free and declined events are left out.",
  inputSchema: z.object(windowSchema),
  execute: async (input, { requestContext }) =>
    safely(async () => {
      const ctx = run(requestContext);
      const from = asLocal(input.from);
      const to = asLocal(input.to);
      const events = await loadWindow(ctx, from, to);
      if (typeof events === "string") return events;
      const busy = busyEvents(events, from, to);
      if (busy.length === 0) return `No busy times between ${from} and ${to}.`;
      const shown = busy.slice(0, MAX_BUSY);
      return [
        `${busy.length} busy block${busy.length === 1 ? "" : "s"}${busy.length > shown.length ? ` (first ${shown.length} shown)` : ""}, local times (${ctx.timeZone}):`,
        ...describeEvents(ctx, shown, false),
      ].join("\n");
    }),
});

export const askUserSuspend = z.object({
  question: z.string(),
  options: z.array(z.object({ label: z.string(), recommended: z.boolean() })),
});
const answerSchema = z.object({ answer: z.string() });

const askUser = createTool({
  id: "ask_user",
  description:
    "Ask the user one question when the right operation depends on a decision only the user can make. 2-5 short options, exactly one recommended; the user may also answer in free text. The run waits for the answer.",
  inputSchema: z.object({
    question: z.string().min(1),
    options: z
      .array(
        z.object({
          label: z.string().min(1).max(120),
          recommended: z.boolean(),
        }),
      )
      .min(2)
      .max(5),
  }),
  suspendSchema: askUserSuspend,
  resumeSchema: answerSchema,
  execute: async (input, context) => {
    const answer = (
      context.agent?.resumeData as { answer?: string } | undefined
    )?.answer;
    if (answer === undefined) {
      return await context.agent?.suspend(input);
    }
    return `The user answered: ${answer}`;
  },
});

const feedbackSchema = z.object({ feedback: z.string() });

const proposeOperations = createTool({
  id: "propose_operations",
  description:
    "Finish: hand the summary and the proposed operations to the user. The run then waits; if the user asks for changes, you get their feedback as the result and call this tool again with the complete updated proposal.",
  inputSchema: proposalSchema,
  suspendSchema: proposalSchema,
  resumeSchema: feedbackSchema,
  execute: async (proposal, context) => {
    const feedback = (
      context.agent?.resumeData as { feedback?: string } | undefined
    )?.feedback;
    if (feedback !== undefined) {
      return `The user asks for changes: ${feedback}`;
    }
    const { refs } = run(context.requestContext);
    const problems = proposalProblems(proposal, (ref) => refs.resolve(ref));
    if (problems.length > 0) {
      return `Not submitted, please fix:\n${problems.join("\n")}`;
    }
    return await context.agent?.suspend(proposal);
  },
});

export const agentTools = {
  search_emails: searchEmails,
  get_email: getEmail,
  get_sent_style_samples: getSentStyleSamples,
  search_calendar: searchCalendar,
  get_free_busy: getFreeBusy,
  ask_user: askUser,
  propose_operations: proposeOperations,
};

/** Tools rendered as their own UI (question card, proposal), not as tool lines. */
export const INTERACTIVE_TOOLS = new Set(["ask_user", "propose_operations"]);
