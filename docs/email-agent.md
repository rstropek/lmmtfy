# Email processing agent

The user starts the agent with **Process** on an email, optionally with an
instruction. The agent can research the mailbox and calendar for the signed-in
user. It presents questions and proposes operations for the user to review,
edit, and select.

## Live runs and saved proposals

A request to `POST /api/agent/runs` opens a server-sent event stream. Steering,
answers, and cancellation arrive in separate requests, so they must reach the
same server process as the open stream. The stream sends keep-alives while the
agent waits for the user, including when a proposal is on screen.

The live Mastra session ends when the browser disconnects or the server
restarts. SQLite stores the reduced timeline, proposal, and completed operation
indexes. Reloading can show and execute a saved proposal. Refinement requires
the original live session.

## Steering and model history

Keep the model, tools, instructions, and earlier messages stable for the life
of a run. Rewriting the history can drop GPT-6.2's prior reasoning. With
`store: false`, the provider must pass the encrypted reasoning items back on
each step.

- Queued steering uses Mastra's `sendSignal()` before the next request.
  Adding it with `messageList.add()` can put later tool calls before the
  steering message.
- **Stop & send** aborts the current stream segment and starts another from
  the last request's history plus the user's message.
- `ask_user` and `propose_operations` suspend the tool call. An answer or
  refinement resumes that call with the user's input.

See [agent configuration and steering](../src/lib/agent/agent.ts) and
[run lifecycle](../src/lib/agent/run.ts).

## Applying a proposal

Research tools read Graph. The [server action](<../src/app/mail/[id]/agent-actions.ts>)
checks that the saved proposal belongs to the signed-in user and matches the
email. Calendar writes resolve event references against the saved run's
allow-list. The review UI flags recipients the agent has never seen.

Successful operations are recorded individually so a retry can skip them.
The app applies the user's chosen disposition only after all selected
operations succeed, then deletes the run record.

## Live smoke test

The [smoke script](../scripts/agent-smoke.mts) exercises a real inbox message and
can test steering and refinement. It performs no Graph writes, but it replaces
and clears the local agent-run record for the selected message. Use a
development database and an email whose saved proposal is safe to discard.
