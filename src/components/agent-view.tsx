"use client";

import {
  type ReactNode,
  useActionState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type ExecuteState,
  executeProposalAction,
  type NoteState,
  saveSenderNoteAction,
} from "@/app/mail/[id]/agent-actions";
import {
  type AgentEvent,
  applyEvent,
  describeToolCall,
  EMPTY_TIMELINE,
  openQuestion,
  type ProposalValue,
  type Question,
  type Timeline,
  type TimelineItem,
} from "@/lib/agent/events";
import {
  type Disposition,
  type Operation,
  unknownRecipients,
} from "@/lib/agent/operations";

const BUTTON =
  "rounded-lg px-3 py-2 text-sm font-medium shadow-sm disabled:opacity-50";
const PRIMARY = `${BUTTON} bg-foreground text-background`;
const SECONDARY = `${BUTTON} border border-border bg-surface`;
const INPUT =
  "w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm";

export type AgentViewProps = {
  messageId: string;
  senderAddress: string | null;
  senderNote: string | null;
  stored: {
    runId: string;
    timeline: Timeline;
    executed: number[];
    instruction: string | null;
  } | null;
};

/** Reads `data:` lines of a server-sent event stream. */
async function* readEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<AgentEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    let end = buffer.indexOf("\n\n");
    while (end >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      for (const line of block.split("\n")) {
        if (line.startsWith("data: ")) yield JSON.parse(line.slice(6));
      }
      end = buffer.indexOf("\n\n");
    }
  }
}

/** The live run: starts it, streams its events, sends steering and cancel. */
function useAgentRun(messageId: string, initial: AgentViewProps["stored"]) {
  const [timeline, setTimeline] = useState<Timeline>(
    initial?.timeline ?? EMPTY_TIMELINE,
  );
  const [live, setLive] = useState(false);
  const [started, setStarted] = useState(initial !== null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  // Leaving the email closes the stream, which cancels the run on the server.
  useEffect(() => () => abort.current?.abort(), []);

  const start = useCallback(
    async (instruction: string) => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setTimeline(EMPTY_TIMELINE);
      setStarted(true);
      setError(null);
      setLive(true);
      try {
        const response = await fetch("/api/agent/runs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messageId,
            instruction: instruction.trim() || null,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }),
          signal: controller.signal,
        });
        if (!response.ok || !response.body) {
          const body = await response.json().catch(() => null);
          throw new Error(body?.error ?? `HTTP ${response.status}`);
        }
        for await (const event of readEvents(response.body)) {
          setTimeline((t) => applyEvent(t, event));
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          setError(e instanceof Error ? e.message : String(e));
        }
      } finally {
        if (abort.current === controller) setLive(false);
      }
    },
    [messageId],
  );

  const post = useCallback(
    async (body: object) => {
      if (!timeline.runId) return;
      setError(null);
      const response = await fetch(`/api/agent/runs/${timeline.runId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).catch((e: unknown) => {
        setError(String(e));
        return null;
      });
      if (response && !response.ok) {
        const json = await response.json().catch(() => null);
        setError(json?.error ?? `HTTP ${response.status}`);
      }
    },
    [timeline.runId],
  );

  return {
    timeline,
    live,
    started,
    error,
    start,
    send: (text: string, stop = false) => post({ type: "message", text, stop }),
    cancel: () => post({ type: "cancel" }),
  };
}

/** Processing of a regular email by the agent; nothing runs until the user starts it. */
export function AgentView({
  messageId,
  senderAddress,
  senderNote,
  stored,
}: AgentViewProps) {
  const run = useAgentRun(messageId, stored);
  const { timeline, live } = run;
  const working = live && timeline.status === "running";
  const question = live ? openQuestion(timeline) : null;

  return (
    <section
      aria-label="Email Butler agent"
      className="space-y-3 border-b border-border px-4 py-3 text-sm"
    >
      {run.started ? (
        <TimelineView timeline={timeline} working={working} />
      ) : null}
      {run.error ? <ErrorText text={run.error} /> : null}
      {timeline.error ? <ErrorText text={timeline.error} /> : null}
      {question ? (
        <QuestionCard question={question} onAnswer={(a) => run.send(a)} />
      ) : null}
      {timeline.proposal && timeline.runId ? (
        <ProposalView
          key={`${timeline.runId}:${JSON.stringify(timeline.proposal.operations)}`}
          messageId={messageId}
          runId={timeline.runId}
          proposal={timeline.proposal}
          executed={
            !live && stored?.runId === timeline.runId ? stored.executed : []
          }
        />
      ) : null}
      {live ? (
        <LiveControls
          working={working}
          placeholder={
            question
              ? "Or answer in your own words…"
              : timeline.proposal
                ? "Change something: more formal · use Du · decline instead…"
                : working
                  ? "Steer the agent: e.g. forward to Karin instead…"
                  : "Tell the agent how to continue…"
          }
          onSend={(text, stop) => run.send(text, stop)}
          onCancel={run.cancel}
        />
      ) : (
        <StartForm
          again={run.started}
          defaultInstruction={stored?.instruction ?? ""}
          onStart={run.start}
        />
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

function ErrorText({ text }: { text: string }) {
  return (
    <p
      role="alert"
      className="text-xs font-semibold text-red-700 dark:text-red-300"
    >
      {text}
    </p>
  );
}

function StartForm({
  again,
  defaultInstruction,
  onStart,
}: {
  again: boolean;
  defaultInstruction: string;
  onStart: (instruction: string) => void;
}) {
  const [instruction, setInstruction] = useState(defaultInstruction);
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onStart(instruction);
      }}
    >
      <AutoGrowTextarea
        aria-label="Instruction for the agent"
        value={instruction}
        onChange={setInstruction}
        placeholder="Optional: decline politely · forward to Karin…"
        className={INPUT}
      />
      <button
        type="submit"
        className={`${again ? SECONDARY : PRIMARY} shrink-0`}
      >
        {again ? "↻ Again" : "✨ Process"}
      </button>
    </form>
  );
}

/**
 * Single-line text field that grows with its content up to `max-h-48`, then
 * scrolls. Enter submits the surrounding form, Shift+Enter adds a line break.
 */
function AutoGrowTextarea({
  value,
  onChange,
  className,
  ...rest
}: {
  value: string;
  onChange: (value: string) => void;
  className: string;
  placeholder: string;
  "aria-label": string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever the text changes
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    // scrollHeight excludes the border; add it back (box-sizing: border-box).
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [value]);
  return (
    <textarea
      {...rest}
      ref={ref}
      rows={1}
      value={value}
      maxLength={2000}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget.form?.requestSubmit();
        }
      }}
      className={`${className} max-h-48 resize-none overflow-y-auto`}
    />
  );
}

function LiveControls({
  working,
  placeholder,
  onSend,
  onCancel,
}: {
  working: boolean;
  placeholder: string;
  onSend: (text: string, stop: boolean) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const submit = (stop: boolean) => {
    if (!text.trim()) return;
    onSend(text.trim(), stop);
    setText("");
  };
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
    >
      <AutoGrowTextarea
        aria-label="Message to the agent"
        value={text}
        onChange={setText}
        placeholder={placeholder}
        className={`${INPUT} min-w-0 flex-1 basis-48`}
      />
      <button type="submit" disabled={!text.trim()} className={SECONDARY}>
        Send
      </button>
      {working ? (
        <>
          <button
            type="button"
            disabled={!text.trim()}
            onClick={() => submit(true)}
            className={SECONDARY}
            title="Abort the current step and continue with this message"
          >
            Stop &amp; send
          </button>
          <button type="button" onClick={onCancel} className={SECONDARY}>
            Cancel
          </button>
        </>
      ) : null}
    </form>
  );
}

function TimelineView({
  timeline,
  working,
}: {
  timeline: Timeline;
  working: boolean;
}) {
  const end = useRef<HTMLLIElement>(null);
  const count = timeline.items.length;
  useEffect(() => {
    if (working && count > 0) end.current?.scrollIntoView({ block: "nearest" });
  }, [working, count]);

  const items = timeline.items.filter(
    (i) => !(i.kind === "text" && i.text.trim() === ""),
  );
  const content = (
    <ol className="space-y-1.5">
      {items.map((item) => (
        <li key={`${item.kind}:${item.id}`}>
          <TimelineEntry item={item} />
        </li>
      ))}
      {working ? (
        <li
          ref={end}
          role="status"
          className="animate-pulse text-xs text-muted"
        >
          Working…
        </li>
      ) : null}
    </ol>
  );
  // A finished run's research is secondary to its result.
  return timeline.proposal && !working ? (
    <details className="text-xs">
      <summary className="cursor-pointer text-muted">
        How the agent got there ({items.filter((i) => i.kind === "tool").length}{" "}
        lookups)
      </summary>
      <div className="mt-2">{content}</div>
    </details>
  ) : (
    content
  );
}

function TimelineEntry({ item }: { item: TimelineItem }) {
  switch (item.kind) {
    case "text":
      return <p className="break-words whitespace-pre-wrap">{item.text}</p>;
    case "reasoning":
      return (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer">💭 Thinking</summary>
          <p className="mt-1 break-words whitespace-pre-wrap">{item.text}</p>
        </details>
      );
    case "tool": {
      const icon =
        item.status === "running" ? "⏳" : item.status === "error" ? "⚠️" : "✓";
      const line = describeToolCall(item.name, item.args);
      const summary = item.result?.split("\n")[0] ?? "";
      return (
        <details className="text-xs">
          <summary className="cursor-pointer break-words text-muted">
            {icon} {line}
            {summary ? ` → ${summary}` : ""}
          </summary>
          {item.result ? (
            <pre className="mt-1 max-h-60 overflow-auto rounded bg-surface p-2 break-words whitespace-pre-wrap">
              {item.result}
            </pre>
          ) : null}
        </details>
      );
    }
    case "question":
      return (
        <p className="text-xs">
          ❓ {item.question.question}
          {item.answer !== null ? (
            <span className="text-muted"> → {item.answer}</span>
          ) : null}
        </p>
      );
    case "steering":
      return <p className="text-xs font-medium">🗣 {item.text}</p>;
    case "notice":
      return <p className="text-xs text-muted">ℹ️ {item.text}</p>;
  }
}

function QuestionCard({
  question,
  onAnswer,
}: {
  question: Question;
  onAnswer: (answer: string) => void;
}) {
  const [sent, setSent] = useState(false);
  return (
    <div className="space-y-2 rounded-lg border border-accent p-3">
      <p className="font-semibold break-words">{question.question}</p>
      <div className="flex flex-wrap gap-2">
        {question.options.map((o) => (
          <button
            key={o.label}
            type="button"
            disabled={sent}
            onClick={() => {
              setSent(true);
              onAnswer(o.label);
            }}
            className={o.recommended ? PRIMARY : SECONDARY}
          >
            {o.label}
            {o.recommended ? " ★" : ""}
          </button>
        ))}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control comes in as children
    <label className="block space-y-0.5">
      <span className="text-xs text-muted">{label}</span>
      {children}
    </label>
  );
}

const KIND_LABEL: Record<Operation["kind"], string> = {
  reply: "↩ Reply",
  replyAll: "↩↩ Reply all",
  forward: "→ Forward",
  sendEmail: "✉ New email",
  createEvent: "📅 New event",
  updateEvent: "📅 Change event",
  deleteEvent: "🗑 Delete event",
  respondToEvent: "📅 Respond",
};

const DISPOSITION_LABEL: Record<Disposition, string> = {
  done: "Read & Done",
  trash: "Trash",
  read: "Mark read, keep in inbox",
};

const list = (values: string[]) => values.join(", ");
const parseList = (value: string) =>
  value
    .split(/[,;\s]+/)
    .map((v) => v.trim())
    .filter(Boolean);

function ProposalView({
  messageId,
  runId,
  proposal,
  executed,
}: {
  messageId: string;
  runId: string;
  proposal: ProposalValue;
  executed: number[];
}) {
  const [ops, setOps] = useState<Operation[]>(proposal.operations);
  const [selected, setSelected] = useState<boolean[]>(() =>
    proposal.operations.map((o, i) => o.preselect && !executed.includes(i)),
  );
  const [disposition, setDisposition] = useState<Disposition>("done");
  const [state, setState] = useState<ExecuteState>({
    error: null,
    results: [],
  });
  const [pending, setPending] = useState(false);

  const done = new Set([
    ...executed,
    ...state.results.filter((r) => r.ok).map((r) => r.index),
  ]);
  const chosen = ops
    .map((op, index) => ({ index, op }))
    .filter(({ index }) => selected[index] && !done.has(index));

  const execute = async () => {
    setPending(true);
    try {
      setState(
        await executeProposalAction({
          messageId,
          runId,
          operations: chosen,
          disposition,
        }),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="break-words">{proposal.summary}</p>
      {ops.length === 0 ? (
        <p className="text-muted">Nothing to do.</p>
      ) : (
        <ol className="space-y-3">
          {ops.map((op, i) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: operations have no id; the list is fixed per proposal
              key={i}
            >
              <OperationCard
                op={op}
                selected={selected[i] ?? false}
                done={done.has(i)}
                result={state.results.find((r) => r.index === i) ?? null}
                proposal={proposal}
                disabled={pending}
                onSelect={(value) =>
                  setSelected((s) => s.map((v, j) => (j === i ? value : v)))
                }
                onChange={(next) =>
                  setOps((all) => all.map((o, j) => (j === i ? next : o)))
                }
              />
            </li>
          ))}
        </ol>
      )}
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
        <legend className="mb-1 text-xs text-muted">Then the email:</legend>
        {(Object.keys(DISPOSITION_LABEL) as Disposition[]).map((d) => (
          <label key={d} className="flex items-center gap-1">
            <input
              type="radio"
              name="disposition"
              value={d}
              checked={disposition === d}
              onChange={() => setDisposition(d)}
              disabled={pending}
            />
            {DISPOSITION_LABEL[d]}
          </label>
        ))}
      </fieldset>
      <button
        type="button"
        onClick={execute}
        disabled={pending}
        className={PRIMARY}
      >
        {pending
          ? "Working…"
          : chosen.length > 0
            ? `Execute ${chosen.length} & ${DISPOSITION_LABEL[disposition]}`
            : DISPOSITION_LABEL[disposition]}
      </button>
      {state.error ? <ErrorText text={state.error} /> : null}
    </div>
  );
}

function OperationCard({
  op,
  selected,
  done,
  result,
  proposal,
  disabled,
  onSelect,
  onChange,
}: {
  op: Operation;
  selected: boolean;
  done: boolean;
  result: { ok: boolean; message: string } | null;
  proposal: ProposalValue;
  disabled: boolean;
  onSelect: (value: boolean) => void;
  onChange: (op: Operation) => void;
}) {
  const locked = disabled || done;
  const strangers = unknownRecipients(op, proposal.knownAddresses);
  // Every field edit keeps the kind; the server validates the result.
  const setField = (key: string, value: unknown) =>
    onChange({ ...op, [key]: value } as Operation);

  return (
    <div
      className={`space-y-2 rounded-lg border p-3 ${selected && !done ? "border-foreground" : "border-border"} ${done ? "opacity-60" : ""}`}
    >
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={selected || done}
          disabled={locked}
          onChange={(e) => onSelect(e.target.checked)}
          className="mt-1"
        />
        <span>
          <span className="font-semibold">
            {KIND_LABEL[op.kind]} · {op.title}
            {done ? " ✓" : ""}
          </span>
          <span className="block text-xs text-muted">{op.reason}</span>
        </span>
      </label>

      {strangers.length > 0 ? (
        <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
          ⚠️ Not seen in this email or your history: {list(strangers)}
        </p>
      ) : null}

      {selected && !done ? (
        <OperationFields
          op={op}
          proposal={proposal}
          locked={locked}
          setField={setField}
        />
      ) : null}

      {result ? (
        <p
          role="status"
          className={`text-xs ${result.ok ? "text-muted" : "font-semibold text-red-700 dark:text-red-300"}`}
        >
          {result.message}
        </p>
      ) : null}
    </div>
  );
}

function OperationFields({
  op,
  proposal,
  locked,
  setField,
}: {
  op: Operation;
  proposal: ProposalValue;
  locked: boolean;
  setField: (key: string, value: unknown) => void;
}) {
  const text = (key: string, value: string, label: string) => (
    <Field label={label}>
      <input
        value={value}
        onChange={(e) => setField(key, e.target.value)}
        className={INPUT}
        disabled={locked}
      />
    </Field>
  );
  const addresses = (key: string, value: string[], label: string) => (
    <Field label={label}>
      <input
        defaultValue={list(value)}
        onChange={(e) => setField(key, parseList(e.target.value))}
        className={INPUT}
        disabled={locked}
      />
    </Field>
  );
  const body = (key: string, value: string, label?: string) => {
    const area = (
      <textarea
        value={value}
        onChange={(e) => setField(key, e.target.value)}
        rows={Math.min(14, Math.max(3, value.split("\n").length + 1))}
        className={INPUT}
        disabled={locked}
      />
    );
    return label ? <Field label={label}>{area}</Field> : area;
  };
  const dateTime = (key: string, value: string, label: string) => (
    <Field label={label}>
      <input
        type="datetime-local"
        value={value}
        onChange={(e) => setField(key, e.target.value.slice(0, 16))}
        className={INPUT}
        disabled={locked}
      />
    </Field>
  );
  const modeSelect =
    "mode" in op ? (
      <Field label="Mode">
        <select
          value={op.mode}
          onChange={(e) => setField("mode", e.target.value)}
          className={INPUT}
          disabled={locked}
        >
          <option value="send">Send</option>
          <option value="draft">Save to Drafts</option>
        </select>
      </Field>
    ) : null;
  const eventLine =
    "eventRef" in op ? (
      <p className="text-xs">
        📅 {proposal.events[op.eventRef] ?? `Unknown event ${op.eventRef}`}
      </p>
    ) : null;

  switch (op.kind) {
    case "reply":
    case "replyAll":
      return (
        <div className="space-y-2">
          {body("text", op.text)}
          {modeSelect}
        </div>
      );
    case "forward":
      return (
        <div className="space-y-2">
          {addresses("to", op.to, "To")}
          {addresses("cc", op.cc, "Cc")}
          {body("text", op.text, "Note")}
          {modeSelect}
        </div>
      );
    case "sendEmail":
      return (
        <div className="space-y-2">
          {addresses("to", op.to, "To")}
          {addresses("cc", op.cc, "Cc")}
          {text("subject", op.subject, "Subject")}
          {body("text", op.text)}
          {modeSelect}
        </div>
      );
    case "createEvent":
      return (
        <div className="grid grid-cols-2 gap-2">
          <div className="col-span-2">
            {text("subject", op.subject, "Subject")}
          </div>
          {dateTime("start", op.start, `Start (${proposal.timeZone})`)}
          {dateTime("end", op.end, "End")}
          <Field label="Show as">
            <select
              value={op.showAs}
              onChange={(e) => setField("showAs", e.target.value)}
              className={INPUT}
              disabled={locked}
            >
              <option value="busy">Busy</option>
              <option value="tentative">Tentative</option>
              <option value="free">Free</option>
              <option value="oof">Out of office</option>
            </select>
          </Field>
          {text("location", op.location ?? "", "Location")}
          <div className="col-span-2">
            {addresses("attendees", op.attendees, "Invite (emails)")}
          </div>
          <label className="col-span-2 flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={op.isOnlineMeeting}
              onChange={(e) => setField("isOnlineMeeting", e.target.checked)}
              disabled={locked}
            />
            Teams meeting
          </label>
          <div className="col-span-2">
            {body("body", op.body, "Description")}
          </div>
        </div>
      );
    case "updateEvent":
      return (
        <div className="space-y-2">
          {eventLine}
          <div className="grid grid-cols-2 gap-2">
            {op.subject !== null ? (
              <div className="col-span-2">
                {text("subject", op.subject, "New subject")}
              </div>
            ) : null}
            {op.start !== null
              ? dateTime("start", op.start, "New start")
              : null}
            {op.end !== null ? dateTime("end", op.end, "New end") : null}
            {op.location !== null
              ? text("location", op.location, "New location")
              : null}
          </div>
        </div>
      );
    case "deleteEvent":
      return (
        <div className="space-y-2">
          {eventLine}
          {op.comment !== null
            ? body("comment", op.comment, "Note to attendees")
            : null}
        </div>
      );
    case "respondToEvent":
      return (
        <div className="space-y-2">
          {eventLine}
          <Field label="Response">
            <select
              value={op.response}
              onChange={(e) => setField("response", e.target.value)}
              className={INPUT}
              disabled={locked}
            >
              <option value="accept">Accept</option>
              <option value="tentative">Tentative</option>
              <option value="decline">Decline</option>
            </select>
          </Field>
          {body("comment", op.comment ?? "", "Comment")}
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={op.sendResponse}
              onChange={(e) => setField("sendResponse", e.target.checked)}
              disabled={locked}
            />
            Notify the organizer
          </label>
        </div>
      );
  }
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
  const [state, action, pending] = useActionState<NoteState, FormData>(
    saveSenderNoteAction,
    { error: null, done: null },
  );
  return (
    <details className="text-xs">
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
        {state.error ? <ErrorText text={state.error} /> : null}
        {state.done && !pending ? (
          <p role="status" className="text-muted">
            {state.done}
          </p>
        ) : null}
      </form>
    </details>
  );
}
