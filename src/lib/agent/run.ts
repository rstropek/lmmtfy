import "server-only";
import { randomUUID } from "node:crypto";
import type { Agent } from "@mastra/core/agent";
import type { MastraDBMessage } from "@mastra/core/memory";
import { RequestContext } from "@mastra/core/request-context";
import {
  emailAgent,
  providerOptions,
  STEP_HOOKS_KEY,
  type StepHooks,
} from "@/lib/agent/agent";
import {
  type AgentEvent,
  applyEvent,
  EMPTY_TIMELINE,
  type ProposalValue,
  type RunStatus,
  type Timeline,
} from "@/lib/agent/events";
import { buildRunInput } from "@/lib/agent/format";
import { eventRefOf, type Proposal } from "@/lib/agent/operations";
import { messageAddresses, RefRegistry } from "@/lib/agent/research";
import { insertRun, updateRun } from "@/lib/agent/store";
import {
  askUserSuspend,
  INTERACTIVE_TOOLS,
  RUN_CONTEXT_KEY,
  type RunContext,
} from "@/lib/agent/tools";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { listAttachments, type Message } from "@/lib/graph/mail";
import { bodyToText } from "@/lib/mail/text";
import { readSenderNote } from "@/lib/sender-notes";

type Queued = { type: "user" | "reactive"; text: string };
type Suspension = { toolName: string; toolCallId: string };
type Listener = (event: AgentEvent) => void;

const globalForRuns = globalThis as unknown as {
  emailButlerRuns?: Map<string, AgentRun>;
};
globalForRuns.emailButlerRuns ??= new Map();
const runs = globalForRuns.emailButlerRuns;

/** A live run of the current process, if the user owns it. */
export function liveRun(userId: string, runId: string): AgentRun | null {
  const run = runs.get(runId);
  return run && run.userId === userId ? run : null;
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * One live agent run for one email: owns the Mastra stream(s), translates
 * them into AG-UI-shaped events, and handles steering, answers and cancel.
 * Runs are live sessions: when the browser disconnects, the run is cancelled.
 *
 * The history sent to the model only ever grows (GPT-6.2 drops its reasoning
 * after edits to earlier items): steering is appended before the next step,
 * answers and refinements resume the suspended tool call, and "stop and
 * steer" restarts from the history of the aborted step plus the message.
 */
export class AgentRun {
  readonly id = randomUUID();
  private timeline: Timeline = { ...EMPTY_TIMELINE, runId: this.id };
  private readonly listeners = new Set<Listener>();
  private readonly queue: Queued[] = [];
  /** History as sent with the latest model request. */
  private history: MastraDBMessage[] = [];
  private segment: AbortController | null = null;
  private segmentRunning = false;
  private stopAndSteer: string | null = null;
  private suspended: Suspension | null = null;
  private mastraRunId: string | null = null;
  private finished = false;
  private steps = 0;
  private tokens = 0;
  private activeMs = 0;
  private readonly nudged = new Set<string>();
  private limitHit = false;
  private tokenLimitHit = false;
  private readonly requestContext = new RequestContext();
  private readonly agent: Agent;

  private constructor(
    readonly userId: string,
    readonly messageId: string,
    private readonly ctx: RunContext,
    private readonly firstMessage: string,
    private readonly ownAddress: string,
    instruction: string | null,
  ) {
    this.agent = emailAgent();
    this.requestContext.set(RUN_CONTEXT_KEY, ctx);
    const hooks: StepHooks = {
      takeQueued: () => this.takeQueued(),
      onRequest: (messages) => {
        this.history = messages;
      },
    };
    this.requestContext.set(STEP_HOOKS_KEY, hooks);
    const now = Date.now();
    insertRun(db(), userId, {
      id: this.id,
      messageId,
      status: "running",
      instruction,
      timeline: this.timeline,
      refs: {},
      result: null,
      executed: [],
      model: env().AI_LARGE_MODEL,
      createdAt: now,
      updatedAt: now,
    });
    runs.set(this.id, this);
  }

  static async create(options: {
    user: CurrentUser;
    message: Message;
    timeZone: string;
    instruction: string | null;
  }): Promise<AgentRun> {
    const { user, message, timeZone, instruction } = options;
    const sender = message.from?.emailAddress.address ?? null;
    const attachments = message.hasAttachments
      ? await listAttachments(user.id, message.id).catch(() => [])
      : [];
    const ctx: RunContext = {
      userId: user.id,
      timeZone,
      messageId: message.id,
      conversationId: message.conversationId,
      refs: new RefRegistry(),
      addresses: new Set(messageAddresses(message)),
      events: new Map(),
    };
    const ownDomain = user.email.split("@")[1];
    const firstMessage = buildRunInput({
      now: new Date(),
      timeZone,
      me: { name: user.name, email: user.email },
      ownDomains: ownDomain ? [ownDomain] : [],
      email: {
        date: message.receivedDateTime,
        from: message.from
          ? `${message.from.emailAddress.name} <${message.from.emailAddress.address}>`
          : "(unknown)",
        to: message.toRecipients.map((r) => r.emailAddress.address),
        cc: message.ccRecipients.map((r) => r.emailAddress.address),
        subject: message.subject,
        text: bodyToText(message.body),
      },
      attachments,
      senderNote: sender ? readSenderNote(db(), user.id, sender) : null,
      instruction,
    });
    return new AgentRun(
      user.id,
      message.id,
      ctx,
      firstMessage,
      user.email.toLowerCase(),
      instruction,
    );
  }

  /** Listens to all events from now on; returns the unsubscribe function. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get status(): RunStatus {
    return this.timeline.status;
  }

  begin(): void {
    this.emit({ type: "RUN_STARTED", runId: this.id });
    void this.runSegment((signal) =>
      this.agent.stream(this.firstMessage, this.options(signal)),
    );
  }

  /**
   * A message from the user. While a question or the proposal is open, it
   * answers/refines; while the agent works, it is appended before the next
   * step (or, with `stop`, after aborting the current one); after the run
   * ended, it continues the same history.
   */
  send(text: string, stop = false): void {
    if (this.finished) return;
    const suspended = this.suspended;
    if (suspended) {
      this.suspended = null;
      const isQuestion = suspended.toolName === "ask_user";
      this.emit(
        isQuestion
          ? { type: "CUSTOM", name: "answer", value: { text } }
          : { type: "CUSTOM", name: "steering", value: { text } },
      );
      const runId = this.mastraRunId;
      void this.runSegment((signal) =>
        this.agent.resumeStream(
          isQuestion ? { answer: text } : { feedback: text },
          {
            ...this.options(signal),
            runId: runId ?? undefined,
            toolCallId: suspended.toolCallId,
          },
        ),
      );
      return;
    }
    this.emit({ type: "CUSTOM", name: "steering", value: { text } });
    if (this.segmentRunning) {
      if (stop) {
        this.stopAndSteer = text;
        this.segment?.abort();
      } else {
        this.queue.push({ type: "user", text });
      }
      return;
    }
    // Continuing after a limit stop is the user's call: fresh budget.
    if (this.limitHit) {
      this.limitHit = false;
      this.steps = 0;
      this.tokens = 0;
      this.activeMs = 0;
      this.nudged.clear();
    }
    this.continueWith([{ type: "user", text }]);
  }

  cancel(reason = "Cancelled."): void {
    if (this.finished) return;
    this.finished = true;
    this.stopAndSteer = null;
    this.segment?.abort();
    if (!this.timeline.proposal) {
      this.emit({ type: "CUSTOM", name: "notice", value: { text: reason } });
      this.emit({ type: "CUSTOM", name: "status", value: "cancelled" });
    }
    this.close();
  }

  private options(signal: AbortSignal) {
    return {
      maxSteps: Math.max(1, env().AGENT_MAX_STEPS - this.steps),
      abortSignal: signal,
      providerOptions: providerOptions(),
      requestContext: this.requestContext,
    };
  }

  private takeQueued(): Queued[] {
    return this.queue.splice(0);
  }

  /** New stream on the history so far (after the end or an aborted step). */
  private continueWith(messages: Queued[]): void {
    const history = this.history;
    void this.runSegment((signal) =>
      this.agent.stream(
        [
          ...history,
          ...messages.map((m) => ({
            role: "user" as const,
            // What Mastra's reactive signal turns into, for a new stream.
            content:
              m.type === "user"
                ? m.text
                : `<system-reminder>${m.text}</system-reminder>`,
          })),
        ] as Parameters<Agent["stream"]>[0],
        this.options(signal),
      ),
    );
  }

  private async runSegment(
    start: (signal: AbortSignal) => Promise<{
      runId: string;
      fullStream: ReadableStream<unknown> | AsyncIterable<unknown>;
      messageList?: unknown;
    }>,
  ): Promise<void> {
    const maxMs = env().AGENT_MAX_SECONDS * 1000;
    const controller = new AbortController();
    this.segment = controller;
    this.segmentRunning = true;
    this.setStatus("running");
    const startedAt = Date.now();
    const left = maxMs - this.activeMs;
    const nudgeTimer = setTimeout(
      () =>
        this.nudge(
          "time",
          "Time is almost up: call propose_operations now with what you have.",
        ),
      Math.max(0, left - maxMs * 0.2),
    );
    let timedOut = false;
    const stopTimer = setTimeout(
      () => {
        timedOut = true;
        controller.abort();
      },
      Math.max(0, left),
    );

    try {
      const stream = await start(controller.signal);
      this.mastraRunId = stream.runId;
      for await (const chunk of stream.fullStream as AsyncIterable<Chunk>) {
        this.handle(chunk);
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        console.error("Agent run failed", e);
        this.fail(errorMessage(e));
      }
    } finally {
      clearTimeout(nudgeTimer);
      clearTimeout(stopTimer);
      this.activeMs += Date.now() - startedAt;
      this.segmentRunning = false;
      if (this.segment === controller) this.segment = null;
    }
    if (this.finished) return;

    if (controller.signal.aborted) {
      const text = this.stopAndSteer;
      this.stopAndSteer = null;
      if (text !== null) {
        // History of the aborted step (incl. queued steering) + the message.
        this.continueWith([...this.queue.splice(0), { type: "user", text }]);
        return;
      }
      if (timedOut) {
        this.limitReached(
          `Stopped after ${env().AGENT_MAX_SECONDS} s (time limit). Send a message to continue.`,
        );
      } else if (this.tokenLimitHit) {
        this.tokenLimitHit = false;
        this.limitReached(
          `Stopped after ${this.tokens} tokens (token limit). Send a message to continue.`,
        );
      }
      return;
    }
    if (this.suspended) {
      this.persist();
      return;
    }
    // The stream ended without waiting for the user.
    if (this.queue.length > 0) {
      this.continueWith(this.queue.splice(0));
      return;
    }
    if (this.timeline.status === "failed") return;
    if (this.steps >= env().AGENT_MAX_STEPS) {
      this.limitReached(
        `Stopped after ${this.steps} steps (step limit). Send a message to continue.`,
      );
      return;
    }
    if (!this.timeline.proposal && !this.nudged.has("finish")) {
      this.nudged.add("finish");
      this.continueWith([
        {
          type: "reactive",
          text: "Finish by calling propose_operations (with an empty list if nothing is to do).",
        },
      ]);
      return;
    }
    this.setStatus(this.timeline.proposal ? "done" : "failed");
    this.persist();
  }

  private limitReached(text: string): void {
    this.limitHit = true;
    this.emit({ type: "CUSTOM", name: "notice", value: { text } });
    this.setStatus(this.timeline.proposal ? "done" : "failed");
    this.persist();
  }

  private nudge(key: string, text: string): void {
    if (this.nudged.has(key) || !this.segmentRunning) return;
    this.nudged.add(key);
    this.queue.push({ type: "reactive", text });
  }

  private handle(chunk: Chunk): void {
    const p = chunk.payload ?? {};
    switch (chunk.type) {
      case "text-start":
        this.emit({ type: "TEXT_MESSAGE_START", messageId: String(p.id) });
        break;
      case "text-delta":
        if (p.text) {
          this.emit({
            type: "TEXT_MESSAGE_CONTENT",
            messageId: String(p.id),
            delta: String(p.text),
          });
        }
        break;
      case "text-end":
        this.emit({ type: "TEXT_MESSAGE_END", messageId: String(p.id) });
        break;
      case "reasoning-delta":
        if (p.text) {
          this.emit({
            type: "REASONING_MESSAGE_CONTENT",
            messageId: String(p.id).split(":")[0],
            delta: String(p.text),
          });
        }
        break;
      case "tool-call": {
        const name = String(p.toolName);
        if (INTERACTIVE_TOOLS.has(name)) break;
        const toolCallId = String(p.toolCallId);
        this.emit({ type: "TOOL_CALL_START", toolCallId, toolCallName: name });
        this.emit({
          type: "TOOL_CALL_ARGS",
          toolCallId,
          delta: JSON.stringify(p.args ?? {}),
        });
        this.emit({ type: "TOOL_CALL_END", toolCallId });
        break;
      }
      case "tool-result": {
        const name = String(p.toolName);
        const result =
          typeof p.result === "string" ? p.result : JSON.stringify(p.result);
        if (
          name === "propose_operations" &&
          result.startsWith("Not submitted")
        ) {
          this.emit({
            type: "CUSTOM",
            name: "notice",
            value: {
              text: `The proposal had problems: ${result.slice(result.indexOf("\n") + 1)}`,
            },
          });
        } else if (!INTERACTIVE_TOOLS.has(name)) {
          this.emit({
            type: "TOOL_CALL_RESULT",
            toolCallId: String(p.toolCallId),
            content: result,
            isError: Boolean(p.isError) || result.startsWith("Error:"),
          });
          this.persist();
        }
        break;
      }
      case "tool-error":
        if (!INTERACTIVE_TOOLS.has(String(p.toolName))) {
          this.emit({
            type: "TOOL_CALL_RESULT",
            toolCallId: String(p.toolCallId),
            content: `Error: ${errorMessage(p.error)}`,
            isError: true,
          });
        }
        break;
      case "tool-call-suspended":
        this.onSuspended(
          String(p.toolName),
          String(p.toolCallId),
          p.suspendPayload,
        );
        break;
      case "step-finish": {
        this.steps += 1;
        const usage = (p.output as { usage?: { totalTokens?: number } })?.usage;
        this.tokens += usage?.totalTokens ?? 0;
        const { AGENT_MAX_STEPS, AGENT_MAX_TOKENS } = env();
        if (this.steps >= AGENT_MAX_STEPS - 2) {
          this.nudge(
            "steps",
            "Only a few steps are left: call propose_operations now with what you have.",
          );
        }
        if (this.tokens >= AGENT_MAX_TOKENS * 0.8) {
          this.nudge(
            "tokens",
            "The token budget is almost used: call propose_operations now with what you have.",
          );
        }
        if (this.tokens >= AGENT_MAX_TOKENS && !this.suspended) {
          this.tokenLimitHit = true;
          this.segment?.abort();
        }
        break;
      }
      case "error":
        this.fail(errorMessage(p.error));
        break;
    }
  }

  private onSuspended(toolName: string, toolCallId: string, payload: unknown) {
    this.suspended = { toolName, toolCallId };
    if (toolName === "ask_user") {
      const question = askUserSuspend.parse(payload);
      this.emit({
        type: "CUSTOM",
        name: "ask_user",
        value: { toolCallId, ...question },
      });
      this.setStatus("waiting_for_user");
    } else {
      this.emit({
        type: "CUSTOM",
        name: "proposal",
        value: this.proposalValue(payload as Proposal),
      });
      this.setStatus("done");
    }
  }

  private proposalValue(proposal: Proposal): ProposalValue {
    const events: Record<string, string> = {};
    for (const op of proposal.operations) {
      const ref = eventRefOf(op);
      if (ref) events[ref] = this.ctx.events.get(ref) ?? ref;
    }
    return {
      ...proposal,
      knownAddresses: [...new Set([...this.ctx.addresses, this.ownAddress])],
      events,
      timeZone: this.ctx.timeZone,
    };
  }

  private fail(message: string): void {
    this.emit({ type: "RUN_ERROR", message });
    this.persist();
  }

  private setStatus(status: RunStatus): void {
    if (this.timeline.status !== status) {
      this.emit({ type: "CUSTOM", name: "status", value: status });
    }
  }

  private emit(event: AgentEvent): void {
    this.timeline = applyEvent(this.timeline, event);
    for (const listener of this.listeners) listener(event);
  }

  private persist(): void {
    try {
      updateRun(
        db(),
        this.userId,
        this.id,
        {
          status: this.timeline.status,
          timeline: this.timeline,
          refs: this.ctx.refs.toJSON(),
          result: this.timeline.proposal,
        },
        Date.now(),
      );
    } catch (e) {
      console.error("Could not store the agent run", e);
    }
  }

  private close(): void {
    this.finished = true;
    this.persist();
    this.emit({ type: "RUN_FINISHED", runId: this.id });
    this.listeners.clear();
    runs.delete(this.id);
  }

  /** The browser went away: a live session ends with it. */
  detach(): void {
    if (!this.finished) this.cancel("Cancelled (page closed).");
  }
}

type Chunk = { type: string; payload?: Record<string, unknown> };
