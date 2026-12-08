import "server-only";
import {
  type AuthenticationResult,
  ConfidentialClientApplication,
  CryptoProvider,
  InteractionRequiredAuthError,
} from "@azure/msal-node";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

/**
 * Delegated Graph scopes requested at sign-in. The app registration must allow
 * these (and the user/admin must have consented).
 */
export const GRAPH_SCOPES = [
  "User.Read",
  "Mail.ReadWrite",
  "Mail.Send",
  "Calendars.ReadWrite",
];

const AUTH_REQUEST_TTL_MS = 10 * 60 * 1000;

export class SignInRequiredError extends Error {
  constructor(message = "Sign-in required") {
    super(message);
    this.name = "SignInRequiredError";
  }
}

export function redirectUri(): string {
  return new URL("/api/auth/callback", env().APP_BASE_URL).toString();
}

/**
 * A fresh client per operation. The token cache is per user and lives in
 * SQLite (users.token_cache); we (de)serialize it explicitly around each call.
 */
function createClient(): ConfidentialClientApplication {
  const { ENTRA_TENANT_ID, ENTRA_APP_ID, ENTRA_CLIENT_SECRET } = env();
  return new ConfidentialClientApplication({
    auth: {
      clientId: ENTRA_APP_ID,
      authority: `https://login.microsoftonline.com/${ENTRA_TENANT_ID}`,
      clientSecret: ENTRA_CLIENT_SECRET,
    },
  });
}

const crypto = new CryptoProvider();

/** First leg: persist PKCE verifier keyed by state, return the Entra URL. */
export async function beginSignIn(
  returnTo: string,
): Promise<{ url: string; state: string }> {
  const { verifier, challenge } = await crypto.generatePkceCodes();
  const state = crypto.createNewGuid();
  const now = Date.now();
  const database = db();
  database
    .prepare("DELETE FROM auth_requests WHERE created_at < ?")
    .run(now - AUTH_REQUEST_TTL_MS);
  database
    .prepare(
      "INSERT INTO auth_requests (state, pkce_verifier, return_to, created_at) VALUES (?, ?, ?, ?)",
    )
    .run(state, verifier, returnTo, now);

  // MSAL defaults to query mode. The callback expects a GET so the browser
  // includes the SameSite=Lax state cookie when returning from Entra.
  const url = await createClient().getAuthCodeUrl({
    scopes: GRAPH_SCOPES,
    redirectUri: redirectUri(),
    codeChallenge: challenge,
    codeChallengeMethod: "S256",
    state,
  });
  return { url, state };
}

export type SignedInUser = { id: string; name: string; email: string };

/** Second leg: redeem the code, store the user's token cache. */
export async function completeSignIn(
  code: string,
  state: string,
): Promise<{ user: SignedInUser; returnTo: string }> {
  const database = db();
  const request = database
    .prepare(
      "DELETE FROM auth_requests WHERE state = ? AND created_at >= ? RETURNING pkce_verifier, return_to",
    )
    .get(state, Date.now() - AUTH_REQUEST_TTL_MS) as
    | { pkce_verifier: string; return_to: string }
    | undefined;
  if (!request) {
    throw new SignInRequiredError("Unknown or expired sign-in request");
  }

  const client = createClient();
  const result = await client.acquireTokenByCode({
    code,
    scopes: GRAPH_SCOPES,
    redirectUri: redirectUri(),
    codeVerifier: request.pkce_verifier,
  });
  if (!result.account) {
    throw new Error("Token response did not contain an account");
  }

  const user: SignedInUser = {
    id: result.account.homeAccountId,
    name: result.account.name ?? result.account.username,
    email: result.account.username,
  };
  database
    .prepare(
      `INSERT INTO users (id, name, email, token_cache, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, email = excluded.email,
         token_cache = excluded.token_cache, updated_at = excluded.updated_at`,
    )
    .run(
      user.id,
      user.name,
      user.email,
      client.getTokenCache().serialize(),
      Date.now(),
    );
  return { user, returnTo: request.return_to };
}

/**
 * Access token for Graph on behalf of the user. Served from the cached token
 * when valid, otherwise refreshed via the stored refresh token.
 * Throws SignInRequiredError when the user has to sign in interactively again.
 */
export async function acquireGraphToken(userId: string): Promise<string> {
  const database = db();
  const row = database
    .prepare("SELECT token_cache FROM users WHERE id = ?")
    .get(userId) as { token_cache: string } | undefined;
  if (!row) throw new SignInRequiredError();

  const client = createClient();
  const cache = client.getTokenCache();
  cache.deserialize(row.token_cache);
  const account = await cache.getAccountByHomeId(userId);
  if (!account) throw new SignInRequiredError();

  let result: AuthenticationResult;
  try {
    result = await client.acquireTokenSilent({ account, scopes: GRAPH_SCOPES });
  } catch (error) {
    if (error instanceof InteractionRequiredAuthError) {
      throw new SignInRequiredError(error.message);
    }
    throw error;
  }

  if (cache.hasChanged()) {
    database
      .prepare("UPDATE users SET token_cache = ?, updated_at = ? WHERE id = ?")
      .run(cache.serialize(), Date.now(), userId);
  }
  return result.accessToken;
}
