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
  `
  CREATE TABLE message_categorizations (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL,         -- Graph message id (changes when moved)
    category TEXT NOT NULL,           -- spam | marketing | notification | regular
    confidence REAL NOT NULL,
    reason TEXT NOT NULL,
    unsubscribe TEXT,
    model TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, message_id)
  );
  `,
  `
  -- Set when the user chose "process as regular email" for spam/marketing.
  ALTER TABLE message_categorizations ADD COLUMN kept_at INTEGER;
  CREATE TABLE user_settings (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (user_id, key)
  );
  CREATE TABLE unsubscribe_list (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sender_address TEXT NOT NULL,     -- lower-cased
    sender_name TEXT NOT NULL,
    instructions TEXT,                -- from the small model; untrusted
    subject TEXT,                     -- example subject
    added_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, sender_address)
  );
  `,
  `
  -- New category "notification": re-ask the model for messages cached as regular.
  DELETE FROM message_categorizations WHERE category = 'regular';
  `,
  `
  -- Large-model analysis of a message: gathered context + suggestions (JSON).
  CREATE TABLE message_analyses (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL,
    context TEXT NOT NULL,
    result TEXT NOT NULL,
    executed TEXT NOT NULL DEFAULT '[]',  -- indexes of suggestions carried out
    model TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, message_id)
  );
  CREATE TABLE sender_notes (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sender_address TEXT NOT NULL,     -- lower-cased
    note TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, sender_address)
  );
  `,
  `
  -- The agent run replaces the one-shot analysis (docs/specs/2026-11-29-email-processing-agent.md).
  DROP TABLE message_analyses;
  CREATE TABLE agent_runs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL,         -- Graph message id (changes when moved)
    status TEXT NOT NULL,             -- running | waiting_for_user | done | cancelled | failed
    instruction TEXT,
    timeline TEXT NOT NULL,           -- reduced AG-UI events (JSON), for replay after reload
    refs TEXT NOT NULL,               -- short reference -> Graph id the agent saw (JSON)
    result TEXT,                      -- proposal (JSON)
    executed TEXT NOT NULL DEFAULT '[]',  -- indexes of operations carried out
    model TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX agent_runs_message ON agent_runs(user_id, message_id);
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
