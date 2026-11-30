"use client";

import { type ReactNode, useActionState, useEffect, useState } from "react";
import {
  type AnalysisState,
  analyzeAction,
  executeAction,
  refineAction,
  saveSenderNoteAction,
} from "@/app/mail/[id]/analysis-actions";
import type {
  AnalysisContext,
  ContextEvent,
  Suggestion,
} from "@/lib/analysis/prompt";
import type { StoredAnalysis } from "@/lib/analysis/store";

const BUTTON =
  "rounded-lg px-3 py-2 text-sm font-medium shadow-sm disabled:opacity-50";
const PRIMARY = `${BUTTON} bg-foreground text-background`;
const SECONDARY = `${BUTTON} border border-border bg-surface`;
const INPUT =
  "w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm";
const INITIAL: AnalysisState = { error: null };

export type AnalysisViewProps = {
  messageId: string;
  senderAddress: string | null;
  senderNote: string | null;
  analysis:
    | (Pick<StoredAnalysis, "result" | "executed" | "model" | "createdAt"> & {
        context: Pick<
          AnalysisContext,
          "senderEmails" | "senderEvents" | "agenda" | "problems" | "timeZone"
        >;
      })
    | null;
};

/** Analysis of a regular email; nothing runs until the user clicks Analyze. */
export function AnalysisView({
  messageId,
  senderAddress,
  senderNote,
  analysis,
}: AnalysisViewProps) {
  return (
    <section
      aria-label="Butler analysis"
      className="space-y-3 border-b border-border px-4 py-3 text-sm"
    >
      {analysis ? (
        <>
          <p className="break-words">{analysis.result.summary}</p>
          {analysis.result.answer ? (
            <p className="rounded-lg bg-surface p-2 break-words">
              💬 {analysis.result.answer}
            </p>
          ) : null}
          {analysis.result.suggestions.length === 0 ? (
            <p className="text-muted">No action suggested.</p>
          ) : (
            <ol className="space-y-3">
              {analysis.result.suggestions.map((s, i) => (
                <li
                  // A new analysis replaces the suggestions and their edits.
                  key={`${analysis.createdAt}:${s.kind}:${s.title}`}
                >
                  <SuggestionCard
                    messageId={messageId}
                    index={i}
                    suggestion={s}
                    executed={analysis.executed.includes(i)}
                    events={analysis.context.senderEvents}
                    timeZone={analysis.context.timeZone}
                  />
                </li>
              ))}
            </ol>
          )}
          <RefineForm messageId={messageId} />
          <details className="text-xs text-muted">
            <summary className="cursor-pointer">
              Context: {analysis.context.senderEmails.length} previous emails,{" "}
              {analysis.context.senderEvents.length} events with the sender,{" "}
              {analysis.context.agenda.length} busy slots · {analysis.model}
            </summary>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {analysis.context.senderEmails.map((e) => (
                <li key={`${e.receivedDateTime}-${e.subject}`}>
                  {e.receivedDateTime.slice(0, 10)} · {e.from} ·{" "}
                  {e.subject ?? "(no subject)"}
                </li>
              ))}
              {analysis.context.senderEvents.map((e) => (
                <li key={e.id}>
                  📅 {e.start.replace("T", " ")} · {e.subject ?? "(no subject)"}
                </li>
              ))}
              {analysis.context.problems.map((p) => (
                <li key={p}>⚠️ {p}</li>
              ))}
            </ul>
          </details>
          <AnalyzeForm messageId={messageId} again />
        </>
      ) : (
        <AnalyzeForm messageId={messageId} />
      )}
      {senderAddress ? (
        <NoteForm
          messageId={messageId}
          sender={senderAddress}
          note={senderNote}
        />
      ) : null}
    </section>
  );
}

function Status({
  state,
  pending,
  pendingText,
}: {
  state: AnalysisState;
  pending: boolean;
  pendingText: string;
}) {
  if (pending) {
    return (
      <p role="status" className="animate-pulse text-xs text-muted">
        {pendingText}
      </p>
    );
  }
  if (state.error) {
    return (
      <p
        role="alert"
        className="text-xs font-semibold text-red-700 dark:text-red-300"
      >
        {state.error}
      </p>
    );
  }
  return state.done ? (
    <p role="status" className="text-xs text-muted">
      {state.done}
    </p>
  ) : null;
}

/** Seconds since `pending` became true, so long model calls feel alive. */
function useElapsed(pending: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!pending) return;
    setSeconds(0);
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [pending]);
  return seconds;
}

function AnalyzeForm({
  messageId,
  again = false,
}: {
  messageId: string;
  again?: boolean;
}) {
  const [state, action, pending] = useActionState<AnalysisState, FormData>(
    (prev, formData) => {
      formData.set(
        "timeZone",
        Intl.DateTimeFormat().resolvedOptions().timeZone,
      );
      return analyzeAction(prev, formData);
    },
    INITIAL,
  );
  const seconds = useElapsed(pending);
  return (
    <form action={action} className="space-y-1">
      <input type="hidden" name="messageId" value={messageId} />
      <button
        type="submit"
        disabled={pending}
        className={again ? SECONDARY : PRIMARY}
      >
        {again ? "↻ Re-analyze (reload context)" : "✨ Analyze"}
      </button>
      <Status
        state={state}
        pending={pending}
        pendingText={`Reading previous emails and calendar, then thinking… ${seconds} s`}
      />
    </form>
  );
}

function RefineForm({ messageId }: { messageId: string }) {
  const [state, action, pending] = useActionState(refineAction, INITIAL);
  const seconds = useElapsed(pending);
  return (
    <form action={action} className="space-y-1">
      <input type="hidden" name="messageId" value={messageId} />
      <div className="flex gap-2">
        <input
          name="instruction"
          placeholder="e.g. more formal · use Du · free slots on Friday?"
          className={INPUT}
          disabled={pending}
        />
        <button type="submit" disabled={pending} className={SECONDARY}>
          Ask
        </button>
      </div>
      <Status
        state={state}
        pending={pending}
        pendingText={`Thinking… ${seconds} s`}
      />
    </form>
  );
}

function NoteForm({
  messageId,
  sender,
  note,
}: {
  messageId: string;
  sender: string;
  note: string | null;
}) {
  const [state, action, pending] = useActionState(
    saveSenderNoteAction,
    INITIAL,
  );
  return (
    <details className="text-xs" open={false}>
      <summary className="cursor-pointer text-muted">
        📝 Notes about {sender}
        {note ? `: ${note.slice(0, 60)}${note.length > 60 ? "…" : ""}` : ""}
      </summary>
      <form action={action} className="mt-1 space-y-1">
        <input type="hidden" name="messageId" value={messageId} />
        <input type="hidden" name="sender" value={sender} />
        <textarea
          name="note"
          defaultValue={note ?? ""}
          rows={2}
          placeholder="e.g. my accountant, we use Du"
          className={INPUT}
        />
        <button type="submit" disabled={pending} className={SECONDARY}>
          Save note
        </button>
        <Status state={state} pending={pending} pendingText="Saving…" />
      </form>
    </details>
  );
}

const KIND_LABEL: Record<Suggestion["kind"], string> = {
  reply: "↩ Reply",
  replyAll: "↩↩ Reply all",
  forward: "→ Forward",
  createEvent: "📅 New event",
  deleteEvent: "🗑 Delete event",
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control comes in as children
    <label className="block space-y-0.5">
      <span className="text-xs text-muted">{label}</span>
      {children}
    </label>
  );
}

function SuggestionCard({
  messageId,
  index,
  suggestion: s,
  executed,
  events,
  timeZone,
}: {
  messageId: string;
  index: number;
  suggestion: Suggestion;
  executed: boolean;
  events: ContextEvent[];
  timeZone: string;
}) {
  const [state, action, pending] = useActionState(executeAction, INITIAL);
  const locked = pending || executed;
  const event =
    s.kind === "deleteEvent" ? events.find((e) => e.id === s.eventId) : null;

  return (
    <form
      action={action}
      className={`space-y-2 rounded-lg border border-border p-3 ${executed ? "opacity-60" : ""}`}
    >
      <input type="hidden" name="messageId" value={messageId} />
      <input type="hidden" name="index" value={index} />
      <input type="hidden" name="kind" value={s.kind} />
      <p className="font-semibold">
        {KIND_LABEL[s.kind]} · {s.title}
        {executed ? " ✓" : ""}
      </p>
      <p className="text-xs text-muted">{s.reason}</p>

      {s.kind === "forward" ? (
        <Field label="To">
          <input
            name="to"
            defaultValue={(s.forwardTo ?? []).join(", ")}
            className={INPUT}
            disabled={locked}
          />
        </Field>
      ) : null}
      {s.kind === "reply" || s.kind === "replyAll" || s.kind === "forward" ? (
        <textarea
          name="text"
          defaultValue={s.text ?? ""}
          rows={Math.min(
            14,
            Math.max(4, (s.text ?? "").split("\n").length + 1),
          )}
          className={INPUT}
          disabled={locked}
        />
      ) : null}

      {s.kind === "createEvent" && s.event ? (
        <div className="grid grid-cols-2 gap-2">
          <div className="col-span-2">
            <Field label="Subject">
              <input
                name="subject"
                defaultValue={s.event.subject}
                className={INPUT}
                disabled={locked}
              />
            </Field>
          </div>
          <Field label={`Start (${timeZone})`}>
            <input
              type="datetime-local"
              name="start"
              defaultValue={s.event.start.slice(0, 16)}
              className={INPUT}
              disabled={locked}
            />
          </Field>
          <Field label="End">
            <input
              type="datetime-local"
              name="end"
              defaultValue={s.event.end.slice(0, 16)}
              className={INPUT}
              disabled={locked}
            />
          </Field>
          <Field label="Show as">
            <select
              name="showAs"
              defaultValue={s.event.showAs}
              className={INPUT}
              disabled={locked}
            >
              <option value="busy">Busy</option>
              <option value="tentative">Tentative</option>
              <option value="free">Free</option>
            </select>
          </Field>
          <Field label="Invite (emails)">
            <input
              name="attendees"
              defaultValue={s.event.attendees.join(", ")}
              className={INPUT}
              disabled={locked}
            />
          </Field>
          <div className="col-span-2">
            <Field label="Description">
              <textarea
                name="body"
                defaultValue={s.event.body}
                rows={2}
                className={INPUT}
                disabled={locked}
              />
            </Field>
          </div>
        </div>
      ) : null}

      {s.kind === "deleteEvent" ? (
        <>
          <input type="hidden" name="eventId" value={s.eventId ?? ""} />
          <p className="text-sm">
            {event
              ? `${event.start.replace("T", " ")} – ${event.end.slice(11)} · ${event.subject ?? "(no subject)"}`
              : "The event is not in the gathered context."}
          </p>
        </>
      ) : null}

      {!executed ? (
        <div className="flex flex-wrap gap-2">
          {s.kind === "reply" ||
          s.kind === "replyAll" ||
          s.kind === "forward" ? (
            <>
              <button
                type="submit"
                name="mode"
                value="send"
                disabled={locked}
                className={PRIMARY}
              >
                Send
              </button>
              <button
                type="submit"
                name="mode"
                value="draft"
                disabled={locked}
                className={SECONDARY}
              >
                Save draft
              </button>
            </>
          ) : s.kind === "createEvent" ? (
            <button
              type="submit"
              disabled={locked || !s.event}
              className={PRIMARY}
            >
              Create event
            </button>
          ) : (
            <button
              type="submit"
              disabled={locked || !event}
              className={PRIMARY}
            >
              Delete event
            </button>
          )}
        </div>
      ) : null}
      <Status state={state} pending={pending} pendingText="Working…" />
    </form>
  );
}
