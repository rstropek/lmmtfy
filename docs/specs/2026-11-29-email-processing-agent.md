# Email processing agent

- **Date**: 2026-11-29
- **Status**: Draft for review; open questions decided (see "Decisions")
- **Replaces**: the "regular email" part of the original plan (`PRODUCT.md`, deleted; see
  `git show 86198a5:PRODUCT.md`) and the uncommitted v1 analysis prototype in
  `src/lib/analysis/`.

## Summary

Regular emails are processed the way a human assistant would do it: read the email,
research what is needed, ask the user only when really unsure, then propose a list of
concrete, self-contained operations (emails, calendar changes). The user picks the
operations and what happens to the email afterwards; the app executes them with
deterministic code.

The research and proposal part is a Mastra agent with read-only tools. The user watches
it live (plan narration and tool calls, streamed with AG-UI-shaped events), can cancel it and can give short steering
messages. It is **not** a chatbot: the goal is to finish one email with as little
interaction as possible. If the agent struggles, the user processes the email manually.

## Scope

Unchanged:

- Categorization with the small model (spam / marketing / notification / regular) and
  its cache.
- The triage flow for spam, marketing and notifications (Trash, Read & Done,
  unsubscribe list, sender review, "Process as regular").
- Navigation, preloading, email rendering, auth, the Done folder setting.

New / replaced:

- Everything that happens with a regular email (and with an email kept via
  "Process as regular"): the v1 "✨ Analyze" flow is replaced by the agent run described
  here.

## User flow

1. The user opens a regular email. The email shows as today, with the triage bar
   (Trash, Read & Done) so manual processing is always one tap away.
2. Optionally the user types an instruction ("decline politely, I'm on vacation",
   "forward to Karin"). Then the user starts the run. A run never starts automatically
   (cost, and the user may just want to read the email).
3. While the agent runs, a compact live view shows:
   - what the agent *says*: a brief plan up front and a one-line note when it changes
     direction;
   - what the agent *does*: each tool call as one line (tool, key arguments, status,
     short result summary, expandable details).
   - **Cancel** and a single-line **steering** input (see below).
4. If the agent asks a question, it is shown as a card with 2–5 options (one marked as
   recommended) plus a free-text answer. The run continues after the answer.
5. At the end the agent presents a short summary of the email and a list of proposed
   operations. Each operation is editable (as in v1) and has a checkbox.
6. The user selects operations and a **disposition** for the email:
   - mark as read and move to the Done folder (default),
   - move to trash,
   - mark as read and leave it in the inbox.
7. The app executes the selected operations, then the disposition, and navigates to the
   next older email (as `triage()` does today). Failures are shown per operation; the
   disposition only runs when all selected operations succeeded.

## The agent

### Model

- Azure OpenAI deployment `AI_LARGE_MODEL` (default `gpt-6.2-sol`) with reasoning
  effort **high**.
- **Responses API** (Rainer's preference; v1 already uses it). Mastra takes an AI SDK
  model instance: `createAzure({ baseURL: AZURE_OPENAI_ENDPOINT, tokenProvider })` from
  `@ai-sdk/azure`, where `tokenProvider = getBearerTokenProvider(new
  DefaultAzureCredential(), "https://cognitiveservices.azure.com/.default")`. No API
  key, same Entra setup as `src/lib/ai/client.ts`. `azure(deployment)` uses the
  Responses API by default (`azure.chat()` would be Chat Completions; we don't use it).
  Azure is not a Mastra model-router provider, so `"azure/<model>"` strings don't
  resolve; the instance is passed as `model`.
- Provider options (`providerOptions.azure`; the exact key, `azure` or `openai`, to be
  checked against the installed `@ai-sdk/azure`): `reasoningEffort: "high"`,
  `store: false` as in v1 (the provider defaults to `true`). With `store: false`, the
  tool loop must pass reasoning items back as encrypted content
  (`include: ["reasoning.encrypted_content"]`) so the model keeps its reasoning across
  steps; verify during implementation. `previousResponseId` is not used.

### Input

The first user message is built deterministically and contains:

- **the current date and time**, with weekday and UTC offset, in the user's time zone
  (e.g. `Sunday, 2026-11-29 09:58 (Europe/Vienna, UTC+01:00)`); the time zone comes
  from the browser, as in v1. The model has no clock and needs it for "next Tuesday",
  deadlines and free slots. It lives in this first user message, not in the system
  prompt, so the cached developer prefix stays identical across runs;
- the user's name and address, the user's own domains;
- the email to process (headers, recipients, plain-text body; attachments as a list of
  names/types only);
- the user's note about the sender (`sender_notes`), if any;
- the user's optional instruction (trusted).

Everything else is fetched by the agent through tools. Email content is untrusted and
wrapped as in v1 (`<<< >>>`, delimiters stripped); the system prompt says so.

### Instructions (system prompt, outline)

- You process exactly one email for the user. Goal: a short summary plus the operations
  the user most likely wants. Proposing *no* operation is fine for pure information.
- Before the first tool call, state your plan in one to three short sentences. When you
  change the plan, say so in one sentence. No other chatter.
- Research only what you need. Ask the user only when the right operation genuinely
  depends on information you cannot find; prefer a recommended default.
- For every email you draft, first look at the style samples for each recipient (see
  `get_sent_style_samples`) and match language, formality (e.g. German "Du"/"Sie"),
  tone, greeting and sign-off.
- Operations must be complete: the app executes them without you.
- Follow steering messages from the user; they override earlier assumptions.

### Tools

All research tools are read-only. Mutating Graph calls never become tools (unchanged
principle from `AGENTS.md`).

| Tool | Purpose | Notes |
| --- | --- | --- |
| `search_emails` | Related emails: by participant, subject/conversation, free text; all folders incl. Sent Items | Graph `$search` / `conversationId`; text bodies, excerpted (≈ 2000 chars) |
| `get_email` | Full text of one email found by `search_emails` | Excerpted (≈ 8000 chars) |
| `get_sent_style_samples` | Last 5 emails the user *sent to* a given address | For tone/formality/language matching; if none, falls back to the last emails *from* that person |
| `search_calendar` | Events in a time window, optionally involving given people or matching a subject | Reuses the paged/cached `calendarView` from v1 (Graph cannot filter by attendee) |
| `get_free_busy` | The user's busy times in a window | For proposing slots without conflicts |
| `ask_user` | Ask one question: 2–5 options, exactly one recommended, free-text answer always allowed | Suspends the run until answered (Mastra `suspend()` / `resumeStream`) |

Later: more sources (e.g. CRM, files, time tracking) and MCP servers via Mastra's MCP
client, also read-only.

Tool results are compact text (not raw Graph JSON) to save tokens. Every id the agent
sees (messages, events) is recorded server-side for the run; operations may only
reference ids from that set.

### Output: operations

The run ends with a structured result (zod schema, structured output): `summary` and
`operations[]`. Each operation is self-contained and carries a one-line `title` and
`reason`.

| Kind | Fields |
| --- | --- |
| `reply` / `replyAll` | `text` (plain text, no quote), `mode` send (default)/draft |
| `forward` | `to[]`, `cc[]`, `text`, `mode` |
| `sendEmail` | new email: `to[]`, `cc[]`, `subject`, `text`, `mode` |
| `createEvent` | `subject`, `start`, `end` (local, user's time zone), `showAs`, `location`, `attendees[]`, `body`, `isOnlineMeeting` |
| `updateEvent` | `eventId` (from the run) and the changed fields |
| `deleteEvent` | `eventId` (from the run); with attendees = cancel with `comment` |
| `respondToEvent` | `eventId`, `response` accept/tentative/decline, `comment`, `sendResponse` |

The user can edit every field before executing. Validation is server-side (as
`executeInput` in v1).

### GPT-6.2 notes for the implementation

From OpenAI's [GPT-6.2 guide](https://developers.openai.com/api/docs/guides/latest-model.md)
(read 2026-11-29) and its [async tool calling guide](https://developers.openai.com/api/docs/guides/async-tool-calling.md).
What applies to us and what follows from it:

**API behaviour**

- **Never edit the history prefix.** From GPT-6.2 on, the Responses API *drops reasoning
  items* after edits to earlier history (changed developer message, changed/removed
  tool calls), model changes, or a change of end user. Quality drops and tokens go up.
  Consequences:
  - Steering and `ask_user` answers are always *appended*; nothing earlier is rewritten.
  - The system prompt, tool list and model stay identical for the whole run (no
    per-step `systemMessages`/`tools`/`model` overrides in Mastra processors, no
    trimming/summarizing processors on the run history).
  - "Stop and steer" keeps the history up to the last *completed* step unchanged and
    discards the aborted step; an aborted tool call must not be left without output.
  - "Refine after the result" continues the same history; it does not rebuild it.
- **Stable instructions as a `developer` message first in `input`**, not in the
  top-level `instructions` field: GPT-6.2 appends top-level `instructions` *after*
  `input`, which makes them ineligible for prompt caching. Check how `@ai-sdk/azure`
  maps Mastra's system prompt (it must end up as the first `developer` item). Per-run
  data (now, time zone, user, the email) goes into the first user message so the
  developer prefix is identical across all runs and caches.
- **Prompt caching**: `prompt_cache_options.ttl: "30m"` fits processing several emails
  in a row (replaces `prompt_cache_retention`).
- **`store: false`**: pass all prior output items back in order, *including encrypted
  reasoning items* (`include: ["reasoning.encrypted_content"]`); `previous_response_id`
  is not available then. Verify Mastra/`@ai-sdk/azure` does this in the tool loop.
- **Parameters**: no `temperature`, `top_p`, `top_logprobs`. Tool calling requires the
  Responses API (already decided).
- **Reasoning effort**: OpenAI suggests starting with `medium`; we start with `high` as
  decided and keep it configurable to compare latency/quality later.
- **Data residency**: GPT-6.2 Sol supports EU data residency; the Azure deployment
  should be in an EU region.

**Async tools (candidate, not v1 of the agent).** GPT-6.2 supports `async: true` on
function tools: the model keeps working after the call and the application delivers
the result later on the original `call_id`, plus an app-defined `wait_for_tasks` tool.
OpenAI's example is exactly our `ask_user` (`request_user_input_async`): ask, keep
researching what doesn't depend on the answer, wait only when needed. Slow research
(the ±3-month calendar scan) would benefit too. Mastra's tool loop and the AI SDK
assume synchronous tool results, so this probably needs our own loop on the Responses
API; Azure support is unverified. Start with the synchronous, suspending `ask_user`
and revisit.

**Prompt content** (adapt OpenAI's recommended snippets into the system prompt)

- *Drafting for an external audience*: consider who reads the email; the recipient
  doesn't have the user's context, so include the background they need. Combine with
  the style matching from `get_sent_style_samples`. When the user gives text to use,
  preserve their wording.
- *Self-contained final answer*: the summary and each operation's `title`/`reason` are
  the user's first look at the result; the narration may be collapsed by then. No
  shorthand from reasoning, tool calls or narration.
- *Task completion and assumptions*: work through to a complete proposal without
  supervision; make reasonable assumptions and state them (in `reason` or the summary)
  instead of asking. Use `ask_user` only when the right operation depends on a decision
  only the user can make. GPT-6.2 otherwise tends to propose a next step and wait,
  which here would end the run early.
- *Persistence vs. budget*: OpenAI's "persist until done" snippet must be balanced with
  "research only what you need" and our step limit; don't copy it verbatim (we have no
  irreversible actions to guard; the model has no write tools at all).
- *Writing style*: GPT-6.2 is concise by default, so drop "be concise" boilerplate; keep
  the narration rule (plan in 1–3 sentences, one sentence on a change of plan) because
  it defines *when* to talk, not just how much.

## Live view, cancel and steering

Goal: enough control to stop a run going the wrong way, not a conversation.

- **Narration**: the agent's text output during the run (plan, change of plan). Reasoning
  summaries of the model may be shown collapsed if the provider returns them.
- **Tool calls**: shown as they start and finish (AG-UI tool call events).
- **Cancel**: aborts the run immediately (`AbortSignal` into the agent stream and into
  running Graph calls). Afterwards the user can start a new run (optionally with an
  instruction) or process the email manually. Nothing has been executed at that point,
  so cancel is always safe.
- **Steering message**: a short text the user sends while the run is going.
  - Default: *after the next tool call*. The message is queued; when the current step's
    tool calls finish, it is added as a user message before the next model step (Mastra
    `processInputStep()`, see Architecture). If the run finishes
    before that, the message starts a continuation of the same run.
  - Option *"stop and steer"*: cancels the current step, then continues the same run
    with the history so far plus the steering message.
- **After the result**: the same input can refine the result ("more formal", "use Du"),
  which continues the run with the steering message. This replaces v1's "refine".
- Not offered: a message history to scroll, free conversations without an email,
  general Q&A. The steering input is a single line and disappears when the run is done
  and the email is processed.

Limits per run (configurable): max steps (e.g. 25), max wall time (e.g. 5 min), and a
token budget. Hitting a limit ends the run with what it has and says so.

## Architecture

### Mastra

- `@mastra/core` `Agent` used in-process from Next.js server code (no separate Mastra
  server). Tools are `createTool()` with zod schemas; they call our existing Graph
  helpers with the signed-in user's id (from the run context, never from the model).
- `ask_user` uses tool suspension (`suspend()` with a `suspendSchema` for the question,
  `resumeSchema` for the answer) and `agent.resumeStream()` with the run id.
- Storage for Mastra (suspended-run snapshots, memory) only if needed; we keep our own
  SQLite (`node:sqlite`) for run records. Whether Mastra's storage adapter can use that
  database or needs its own file is to be decided during implementation.

- Steering "after the next tool call" = an input processor whose `processInputStep()`
  appends queued steering messages to the live `messageList` before the next model
  step (runs at every step of the loop, including tool-call continuations).

### Client protocol

- Server → client: a Route Handler (e.g. `POST /api/agent/runs`) streaming SSE with our
  own small, typed event union. Event names and shapes follow AG-UI (run
  started/finished/error, text message start/content/end, tool call
  start/args/end/result, custom events for `ask_user` and the final operations), so
  switching to real AG-UI later is mechanical. See "Technology choices".
- Cancel, steering messages and `ask_user` answers are separate requests that address
  the run by id. They need a server-side registry of active runs (`globalThis`, per
  process, like the other caches). The app runs as a single process, so that is
  sufficient.

### Technology choices

Rainer's starting idea was Mastra + AG-UI. Evaluated against alternatives:

**Agent runtime: Mastra (kept).** Alternatives considered:

- *OpenAI Agents SDK (JS)*: native Responses API on the `openai` client we already wire
  to Entra, and its `RunState` serializes to a string (`toString()`/`fromString()`),
  which would make resumable runs trivial to store in our SQLite; `addInput()` stages
  user input before the next model call. Downsides: OpenAI-first (Anthropic later would
  need its AI SDK adapter), and `addInput()` targets *paused* runs, so mid-run steering
  is less direct than in Mastra.
- *Hand-rolled loop on `responses.create`*: ~200 lines, full control over steering,
  cancel and persistence, no new dependency. Downsides: we would rebuild the tool
  loop, MCP client, and provider abstraction ourselves.
- Mastra wins on: provider neutrality (Anthropic stays an option), built-in MCP client,
  per-step hooks for steering (`processInputStep`), tool suspension for `ask_user`.
  Cost: an extra abstraction between us and the Responses API (Entra token, reasoning
  effort and `store` go through `@ai-sdk/azure`, which does target the Responses API;
  see "Model"), and resumable runs would need a
  Mastra storage adapter. Runs are live sessions (decision 1), so this cost does not
  apply. **If runs ever need to be resumable, the OpenAI Agents SDK becomes the better fit.**

**Client protocol: AG-UI shapes, not the AG-UI stack.** `@ag-ui/mastra` wraps an agent
into an AG-UI run that is one request/response stream. Our needs sit partly outside
that model: steering, cancel and `ask_user` answers are side-channel requests to a
running run, and there is exactly one first-party client and no chat UI (so CopilotKit
brings nothing). A typed SSE union with AG-UI event names is a few dozen lines, keeps
the wire format under our control, and costs four fewer dependencies. Revisit if we
want a second client or a ready-made AG-UI front end.

### Persistence

New table (replaces `message_analyses`), sketch:

```sql
CREATE TABLE agent_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  status TEXT NOT NULL,          -- running | waiting_for_user | done | cancelled | failed
  instruction TEXT,
  events TEXT NOT NULL,          -- AG-UI events (JSON), for replay after reload
  known_ids TEXT NOT NULL,       -- message/event ids the agent saw
  result TEXT,                   -- summary + operations (JSON)
  executed TEXT NOT NULL DEFAULT '[]',
  model TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
```

Like v1, Graph message ids change when the email is moved, so runs are only reachable
while the email stays in the inbox; after the disposition the run is deleted.

### Execution

`executeOperations()` (successor of v1 `executeSuggestion()`): plain Graph calls,
triggered only by the user. Checks:

- `eventId`s must be in the run's `known_ids`;
- recipients that never appeared in the email or the research are highlighted in the UI
  before sending (guard against prompt injection steering an email to a stranger);
- after calendar changes `forgetCalendar()`, after moving the email `forgetMailbox()`.

The disposition reuses `triage()` (`src/lib/triage/`).

## Reuse of the v1 prototype (uncommitted, not to be committed as is)

| v1 part | Fate |
| --- | --- |
| `gatherContext()` (`context.ts`) | Split into tools; its calendar cache and `involves()` move into `search_calendar`/`get_free_busy` |
| `searchParticipantMessages`, `respondToMessage` (`graph/mail.ts`) | Kept; extended (sent-items search, new email) |
| `graph/calendar.ts` | Kept; extended (update, respond, cancel) |
| `prompt.ts`: `untrusted()`, email/event rendering | Kept for tool results and the input message |
| `prompt.ts`: system prompt, `analysisSchema` | Replaced by agent instructions and operation schema |
| `analyze.ts` (single call + refine) | Replaced by the agent run and steering |
| `execute.ts`, `input.ts` | Kept and extended to the new operation kinds and the disposition |
| `store.ts`: sender notes | Kept |
| `store.ts`: `message_analyses` | Replaced by `agent_runs` |
| `analysis-view.tsx` (editable suggestion forms) | Forms reused; trigger/refine UI replaced by the live run view |
| `AI_LARGE_MODEL` env setting | Kept |

## Deviations from the original plan

- **LLM provider**: Azure OpenAI with Entra auth instead of Anthropic. `ANTHROPIC_API_KEY`
  stays commented out in `.env.example` for possible later use.
- **Models**: `gpt-6-luna` (small, categorization) and `gpt-6.2-sol` with high reasoning
  (large) instead of Haiku/Opus.
- **Configuration** stays in `.env` (plus per-user settings in SQLite such as the Done
  folder). The "analysis prompt template file" is dropped; the agent's instructions live
  in code.
- **Context gathering** is agentic (tools) instead of a fixed pre-fetch of 5 emails and
  ±3 months of calendar.
- **"Refine with a prompt"** becomes steering of a live run; still no general chat.
- **New**: `ask_user` questions, disposition choice, `notification` category
  (already implemented).

## Decisions (2026-11-29)

1. **Run lifetime: live session.** A run lives as long as the page streams it; reload
   or navigating away cancels it. Its events are stored, so a reload shows what
   happened, but the run does not continue. Runtime therefore: **Mastra** (see
   "Technology choices"); no Mastra snapshot storage needed.
2. **v1 prototype is not committed as a baseline.** Its files stay in the working tree
   and are reused/replaced in place during implementation (see "Reuse of the v1
   prototype"). The v1 migration entry (`message_analyses`, `sender_notes`) is
   nevertheless kept and `message_analyses` is dropped by a *new* migration: the dev
   database has already applied it (`PRAGMA user_version`), so rewriting the entry
   would leave that database without `agent_runs`.
3. **Run record is deleted** after the disposition (no email content kept beyond
   processing).
4. **Emails are sent directly by default**; Drafts can be chosen per operation.
5. **Responses API** for the agent (via `@ai-sdk/azure` under Mastra), not Chat
   Completions.
6. **No AI footer for now.** An "AI-assisted" footer in outgoing emails was
   considered and postponed; it may come back in a later spec.
