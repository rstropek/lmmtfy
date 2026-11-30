import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonBody, jsonError } from "@/lib/agent/http";
import { liveRun } from "@/lib/agent/run";
import { getCurrentUser } from "@/lib/auth/session";

const inputSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("message"),
    text: z.string().trim().min(1).max(2000),
    /** Abort the current step instead of waiting for it. */
    stop: z.boolean().default(false),
  }),
  z.object({ type: z.literal("cancel") }),
]);

/** Steering messages, answers to questions, refinements and cancel. */
export async function POST(
  request: NextRequest,
  // Not RouteContext: .next/types and .next/dev/types declare it with
  // different route unions, which breaks the global interface merge.
  ctx: { params: Promise<{ runId: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return jsonError(401, "Sign in first.");
  const parsed = inputSchema.safeParse(await jsonBody(request));
  if (!parsed.success) return jsonError(400, "Invalid request.");
  const { runId } = await ctx.params;
  const run = liveRun(user.id, runId);
  if (!run) return jsonError(404, "This run is no longer active.");

  const input = parsed.data;
  if (input.type === "cancel") run.cancel();
  else run.send(input.text, input.stop);
  return Response.json({ status: run.status });
}
