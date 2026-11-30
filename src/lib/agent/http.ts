import "server-only";
import type { NextRequest } from "next/server";

/**
 * JSON body of an agent request, or null. Requiring application/json makes
 * cross-site form posts impossible (they would need a CORS preflight).
 */
export async function jsonBody(request: NextRequest): Promise<unknown> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return null;
  }
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function jsonError(status: number, error: string): Response {
  return Response.json({ error }, { status });
}
