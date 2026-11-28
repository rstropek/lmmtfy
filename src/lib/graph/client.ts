import "server-only";
import { acquireGraphToken, SignInRequiredError } from "@/lib/auth/msal";

const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

export class GraphError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "GraphError";
  }
}

/** Minimal typed fetch against Microsoft Graph with the user's delegated token. */
export async function graphGet<T>(
  userId: string,
  pathAndQuery: string,
  headers: Record<string, string> = {},
): Promise<T> {
  const token = await acquireGraphToken(userId);
  const response = await fetch(`${GRAPH_BASE}${pathAndQuery}`, {
    headers: { Authorization: `Bearer ${token}`, ...headers },
    cache: "no-store",
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;
    if (response.status === 401) {
      throw new SignInRequiredError(body?.error?.message);
    }
    throw new GraphError(
      response.status,
      body?.error?.code ?? "unknown",
      body?.error?.message ?? response.statusText,
    );
  }
  return (await response.json()) as T;
}
