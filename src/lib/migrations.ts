import type { DatabaseSync } from "node:sqlite";

/**
 * Append-only list of schema migrations. Index + 1 is the schema version stored
 * in `PRAGMA user_version`. Never edit an existing entry; add a new one.
 */
export const migrations: readonly string[] = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,              -- MSAL homeAccountId (<oid>.<tid>)
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    token_cache TEXT NOT NULL,        -- serialized MSAL token cache
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE sessions (
    id_hash TEXT PRIMARY KEY,         -- sha256 of the session cookie value
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_user_id ON sessions(user_id);
  CREATE TABLE auth_requests (
    state TEXT PRIMARY KEY,
    pkce_verifier TEXT NOT NULL,
    return_to TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  `,
];

export function migrate(database: DatabaseSync): void {
  const row = database.prepare("PRAGMA user_version").get() as {
    user_version: number;
  };
  for (let v = row.user_version; v < migrations.length; v++) {
    database.exec("BEGIN");
    try {
      database.exec(migrations[v]);
      database.exec(`PRAGMA user_version = ${v + 1}`);
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }
}
