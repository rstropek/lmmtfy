import type { NextRequest } from "next/server";
import { z } from "zod";
import type { AgentEvent } from "@/lib/agent/events";
import { jsonBody, jsonError } from "@/lib/agent/http";
import { AgentRun } from "@/lib/agent/run";
import { SignInRequiredError } from "@/lib/auth/msal";
import { getCurrentUser } from "@/lib/auth/session";
import { getMessage } from "@/lib/graph/mail";

const startSchema = z.object({
  messageId: z.string().min(1),
  instruction: z.string().trim().max(2000).nullable(),
  timeZone: z.string().min(1).max(100),
});

function validTimeZone(value: string): string {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions()
      .timeZone;
  } catch {
    return "UTC";
  }
}

/**
 * Starts an agent run for an email and streams its events (SSE). The run is a
 * live session: when the browser closes the stream, the run is cancelled.
 * Steering, answers and cancel go to /api/agent/runs/[runId].
 */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return jsonError(401, "Sign in first.");
  const parsed = startSchema.safeParse(await jsonBody(request));
  if (!parsed.success) return jsonError(400, "Invalid request.");
  const { messageId, instruction, timeZone } = parsed.data;

  let run: AgentRun;
  try {
    const message = await getMessage(user.id, messageId);
    run = await AgentRun.create({
      user,
      message,
      timeZone: validTimeZone(timeZone),
      instruction: instruction || null,
    });
  } catch (e) {
    if (e instanceof SignInRequiredError) return jsonError(401, e.message);
    console.error("Could not start the agent run", e);
    return jsonError(500, e instanceof Error ? e.message : String(e));
  }

  const encoder = new TextEncoder();
  let unsubscribe = () => {};
  let keepAlive: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: AgentEvent) => {
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(event)}\n\n`),
          );
          if (event.type === "RUN_FINISHED") {
            clearInterval(keepAlive);
            controller.close();
          }
        } catch {
          // The client is gone; `cancel` below ends the run.
        }
      };
      unsubscribe = run.subscribe(send);
      // Proxies (e.g. Tailscale serve) close idle connections while the run
      // waits for the user.
      keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": keep-alive\n\n"));
        } catch {
          clearInterval(keepAlive);
        }
      }, 15_000);
      run.begin();
    },
    cancel() {
      clearInterval(keepAlive);
      unsubscribe();
      run.detach();
    },
  });
  request.signal.addEventListener("abort", () => {
    clearInterval(keepAlive);
    unsubscribe();
    run.detach();
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
