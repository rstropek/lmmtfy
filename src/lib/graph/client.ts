import "server-only";
import {
  Client,
  GraphError,
  type GraphRequest,
} from "@microsoft/microsoft-graph-client";
import { acquireGraphToken, SignInRequiredError } from "@/lib/auth/msal";
import type { GraphQuery } from "@/lib/mail/queries";

export { GraphError };

/**
 * Official Graph client for one user. Its default middleware adds the token
 * (per request, via our MSAL cache) and retries throttled (429/503) requests.
 */
function graphClient(userId: string): Client {
  return Client.initWithMiddleware({
    authProvider: { getAccessToken: () => acquireGraphToken(userId) },
  });
}

/**
 * Runs `fn` against the user's Graph client. The client wraps errors thrown by
 * the auth provider into a GraphError (code = error name), so a required
 * interactive sign-in is mapped back to SignInRequiredError here.
 */
export async function withGraph<T>(
  userId: string,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  try {
    return await fn(graphClient(userId));
  } catch (e) {
    if (
      e instanceof GraphError &&
      (e.statusCode === 401 || e.code === "SignInRequiredError")
    ) {
      throw new SignInRequiredError(e.message);
    }
    throw e;
  }
}

/** Applies a pure `GraphQuery` with the client's fluent API. */
export function request(client: Client, query: GraphQuery): GraphRequest {
  let r = client.api(query.path);
  if (query.select) r = r.select([...query.select]);
  if (query.filter) r = r.filter(query.filter);
  if (query.orderby) r = r.orderby(query.orderby);
  if (query.top !== undefined) r = r.top(query.top);
  if (query.count) r = r.count(true);
  return r;
}

export function graphGet<T>(userId: string, query: GraphQuery): Promise<T> {
  return withGraph(userId, (client) => request(client, query).get());
}
