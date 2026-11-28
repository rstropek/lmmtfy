import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

export const SESSION_COOKIE = "eb_session";
export const SIGNIN_STATE_COOKIE = "eb_signin_state";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type CurrentUser = { id: string; name: string; email: string };

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function secureCookies(): boolean {
  return env().APP_BASE_URL.startsWith("https://");
}

/** Creates a session row and sets the session cookie (Route Handlers / Server Functions only). */
export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  const database = db();
  database.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
  database
    .prepare(
      "INSERT INTO sessions (id_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
    )
    .run(hash(token), userId, now, now + SESSION_TTL_MS);

  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: secureCookies(),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

/** Returns the signed-in user or null. Reads cookies, so callers must render behind <Suspense>. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  // cookies() alone doesn't stop prerendering: the per-session App Shell is
  // prerendered with cookies, where Date.now() is not allowed.
  await connection();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = db()
    .prepare(
      `SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id_hash = ? AND s.expires_at > ?`,
    )
    .get(hash(token), Date.now()) as CurrentUser | undefined;
  return row ? { id: row.id, name: row.name, email: row.email } : null;
}

/** Deletes the session row and cookie (Route Handlers / Server Functions only). */
export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    db().prepare("DELETE FROM sessions WHERE id_hash = ?").run(hash(token));
  }
  store.delete(SESSION_COOKIE);
}
