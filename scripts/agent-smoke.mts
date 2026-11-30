/**
 * Live smoke test of the email agent, read-only: runs the agent on an inbox
 * email of the first signed-in user (from the dev database) and prints the
 * events; questions get the recommended answer, nothing is executed.
 *
 *   npx tsx --conditions=react-server --env-file=.env scripts/agent-smoke.mts [messageId] [instruction]
 *
 * SMOKE_STEER="…" steers after the first tool result (SMOKE_STOP=1: stop and
 * steer), SMOKE_REFINE="…" asks for changes to the first proposal.
 */
import type { AgentEvent } from "@/lib/agent/events";
import { AgentRun } from "@/lib/agent/run";
import { deleteRuns } from "@/lib/agent/store";
import { db } from "@/lib/db";
import { getMessage, getNewestMessageId } from "@/lib/graph/mail";

const user = db()
  .prepare("SELECT id, name, email FROM users ORDER BY updated_at DESC LIMIT 1")
  .get() as { id: string; name: string; email: string } | undefined;
if (!user) throw new Error("Sign in to the app first.");

const messageId = process.argv[2] || (await getNewestMessageId(user.id));
if (!messageId) throw new Error("The inbox is empty.");
const message = await getMessage(user.id, messageId);
console.log(
  `Email: ${message.subject} (from ${message.from?.emailAddress.address})`,
);

const run = await AgentRun.create({
  user,
  message,
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  instruction: process.argv[3] ?? null,
});
const started = Date.now();
const t = () => `${((Date.now() - started) / 1000).toFixed(1)}s`;
let text = "";
let steered = false;
let refined = false;

await new Promise<void>((resolve) => {
  run.subscribe((e: AgentEvent) => {
    switch (e.type) {
      case "TEXT_MESSAGE_CONTENT":
        text += e.delta;
        break;
      case "TEXT_MESSAGE_END":
        console.log(`${t()} 💬 ${text}`);
        text = "";
        break;
      case "TOOL_CALL_ARGS":
        console.log(`${t()} 🔧 ${e.delta}`);
        break;
      case "TOOL_CALL_RESULT":
        console.log(
          `${t()}    → ${e.content.split("\n")[0]}${e.isError ? " (error)" : ""}`,
        );
        if (process.env.SMOKE_STEER && !steered) {
          steered = true;
          console.log(`${t()} 🗣 ${process.env.SMOKE_STEER}`);
          run.send(process.env.SMOKE_STEER, process.env.SMOKE_STOP === "1");
        }
        break;
      case "REASONING_MESSAGE_CONTENT":
        break;
      case "RUN_ERROR":
        console.log(`${t()} ❌ ${e.message}`);
        break;
      case "RUN_FINISHED":
        resolve();
        break;
      case "CUSTOM":
        if (e.name === "ask_user") {
          const pick =
            e.value.options.find((o) => o.recommended) ?? e.value.options[0];
          console.log(`${t()} ❓ ${e.value.question} → ${pick.label}`);
          setTimeout(() => run.send(pick.label), 100);
        } else if (e.name === "proposal") {
          const { knownAddresses, ...shown } = e.value;
          console.log(
            `${t()} ✅ ${JSON.stringify(shown, null, 2)} (${knownAddresses.length} known addresses)`,
          );
          if (process.env.SMOKE_REFINE && !refined) {
            refined = true;
            console.log(`${t()} 🗣 ${process.env.SMOKE_REFINE}`);
            setTimeout(() => run.send(process.env.SMOKE_REFINE as string), 100);
          } else {
            setTimeout(() => run.cancel("Smoke test done."), 100);
          }
        } else if (e.name === "status" && e.value === "failed") {
          setTimeout(() => run.cancel("Failed."), 100);
        } else {
          console.log(`${t()} ${e.name}: ${JSON.stringify(e.value)}`);
        }
        break;
    }
  });
  run.begin();
});
deleteRuns(db(), user.id, message.id);
process.exit(0);
