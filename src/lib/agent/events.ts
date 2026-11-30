/**
 * Wire format of an agent run (server → browser, SSE) and the reducer both
 * sides use to turn it into a timeline. Event names and shapes follow AG-UI
 * (https://docs.ag-ui.com/concepts/events), so moving to the real protocol
 * later is mechanical; app-specific events are CUSTOM events.
 */
import type { Proposal } from "@/lib/agent/operations";

export type RunStatus =
  | "running"
  | "waiting_for_user"
  | "done"
  | "cancelled"
  | "failed";

export type Question = {
  toolCallId: string;
  question: string;
  options: { label: string; recommended: boolean }[];
};

export type ProposalValue = Proposal & {
  /** Addresses seen in the email or the research (unknown recipients get flagged). */
  knownAddresses: string[];
  /** eventRef → short description of events the operations may refer to. */
  events: Record<string, string>;
  timeZone: string;
};

export type AgentEvent =
  | { type: "RUN_STARTED"; runId: string }
  | { type: "RUN_FINISHED"; runId: string }
  | { type: "RUN_ERROR"; message: string }
  | { type: "TEXT_MESSAGE_START"; messageId: string }
  | { type: "TEXT_MESSAGE_CONTENT"; messageId: string; delta: string }
  | { type: "TEXT_MESSAGE_END"; messageId: string }
  | { type: "REASONING_MESSAGE_CONTENT"; messageId: string; delta: string }
  | { type: "TOOL_CALL_START"; toolCallId: string; toolCallName: string }
  | { type: "TOOL_CALL_ARGS"; toolCallId: string; delta: string }
  | { type: "TOOL_CALL_END"; toolCallId: string }
  | {
      type: "TOOL_CALL_RESULT";
      toolCallId: string;
      content: string;
      isError?: boolean;
    }
  | { type: "CUSTOM"; name: "status"; value: RunStatus }
  | { type: "CUSTOM"; name: "ask_user"; value: Question }
  | { type: "CUSTOM"; name: "answer"; value: { text: string } }
  | { type: "CUSTOM"; name: "steering"; value: { text: string } }
  | { type: "CUSTOM"; name: "notice"; value: { text: string } }
  | { type: "CUSTOM"; name: "proposal"; value: ProposalValue };

export type TimelineItem =
  | { kind: "text"; id: string; text: string }
  | { kind: "reasoning"; id: string; text: string }
  | {
      kind: "tool";
      id: string;
      name: string;
      args: string;
      status: "running" | "done" | "error";
      result: string | null;
    }
  | { kind: "question"; id: string; question: Question; answer: string | null }
  | { kind: "steering"; id: string; text: string }
  | { kind: "notice"; id: string; text: string };

export type Timeline = {
  runId: string | null;
  status: RunStatus;
  items: TimelineItem[];
  proposal: ProposalValue | null;
  error: string | null;
};

export const EMPTY_TIMELINE: Timeline = {
  runId: null,
  status: "running",
  items: [],
  proposal: null,
  error: null,
};

/** Tool results shown in the UI are capped; the model gets the full text. */
export const RESULT_PREVIEW_LIMIT = 2000;

function update<T extends TimelineItem>(
  items: TimelineItem[],
  id: string,
  kind: T["kind"],
  change: (item: T) => T,
): TimelineItem[] {
  return items.map((item) =>
    item.id === id && item.kind === kind ? change(item as T) : item,
  );
}

let counter = 0;
const localId = (prefix: string) => `${prefix}-${++counter}`;

export function applyEvent(state: Timeline, event: AgentEvent): Timeline {
  switch (event.type) {
    case "RUN_STARTED":
      return { ...state, runId: event.runId, status: "running", error: null };
    case "RUN_FINISHED":
      return state;
    case "RUN_ERROR":
      return { ...state, status: "failed", error: event.message };
    case "TEXT_MESSAGE_START":
      return {
        ...state,
        items: [
          ...state.items,
          { kind: "text", id: event.messageId, text: "" },
        ],
      };
    case "TEXT_MESSAGE_CONTENT":
      return {
        ...state,
        items: update<Extract<TimelineItem, { kind: "text" }>>(
          state.items,
          event.messageId,
          "text",
          (item) => ({ ...item, text: item.text + event.delta }),
        ),
      };
    case "TEXT_MESSAGE_END":
      return state;
    case "REASONING_MESSAGE_CONTENT": {
      const last = state.items.at(-1);
      if (last?.kind === "reasoning" && last.id === event.messageId) {
        return {
          ...state,
          items: [
            ...state.items.slice(0, -1),
            { ...last, text: last.text + event.delta },
          ],
        };
      }
      return {
        ...state,
        items: [
          ...state.items,
          { kind: "reasoning", id: event.messageId, text: event.delta },
        ],
      };
    }
    case "TOOL_CALL_START":
      return {
        ...state,
        items: [
          ...state.items,
          {
            kind: "tool",
            id: event.toolCallId,
            name: event.toolCallName,
            args: "",
            status: "running",
            result: null,
          },
        ],
      };
    case "TOOL_CALL_ARGS":
      return {
        ...state,
        items: update<Extract<TimelineItem, { kind: "tool" }>>(
          state.items,
          event.toolCallId,
          "tool",
          (item) => ({ ...item, args: item.args + event.delta }),
        ),
      };
    case "TOOL_CALL_END":
      return state;
    case "TOOL_CALL_RESULT":
      return {
        ...state,
        items: update<Extract<TimelineItem, { kind: "tool" }>>(
          state.items,
          event.toolCallId,
          "tool",
          (item) => ({
            ...item,
            status: event.isError ? "error" : "done",
            result: event.content.slice(0, RESULT_PREVIEW_LIMIT),
          }),
        ),
      };
    case "CUSTOM":
      switch (event.name) {
        case "status":
          return { ...state, status: event.value };
        case "ask_user":
          return {
            ...state,
            items: [
              ...state.items,
              {
                kind: "question",
                id: `q-${event.value.toolCallId}`,
                question: event.value,
                answer: null,
              },
            ],
          };
        case "answer": {
          const open = state.items.findLast(
            (i) => i.kind === "question" && i.answer === null,
          );
          return open
            ? {
                ...state,
                items: update<Extract<TimelineItem, { kind: "question" }>>(
                  state.items,
                  open.id,
                  "question",
                  (item) => ({ ...item, answer: event.value.text }),
                ),
              }
            : state;
        }
        case "steering":
          return {
            ...state,
            items: [
              ...state.items,
              { kind: "steering", id: localId("s"), text: event.value.text },
            ],
          };
        case "notice":
          return {
            ...state,
            items: [
              ...state.items,
              { kind: "notice", id: localId("n"), text: event.value.text },
            ],
          };
        case "proposal":
          return { ...state, proposal: event.value };
      }
  }
  return state;
}

/** The open question, if the run waits for an answer. */
export function openQuestion(state: Timeline): Question | null {
  if (state.status !== "waiting_for_user") return null;
  const item = state.items.findLast((i) => i.kind === "question");
  return item?.kind === "question" && item.answer === null
    ? item.question
    : null;
}

/** One line for a tool call: its name and the most telling argument values. */
export function describeToolCall(name: string, args: string): string {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(args || "{}");
  } catch {
    return name;
  }
  const values = Object.values(parsed)
    .filter(
      (v) =>
        (typeof v === "string" && v !== "") ||
        typeof v === "number" ||
        (Array.isArray(v) && v.length > 0),
    )
    .map((v) => (Array.isArray(v) ? v.join(", ") : String(v)))
    .join(" · ");
  return values ? `${name}: ${values}` : name;
}
