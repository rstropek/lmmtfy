import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { env } from "@/lib/env";
import { migrate } from "@/lib/migrations";

const globalForDb = globalThis as unknown as { emailButlerDb?: DatabaseSync };

// Module-level, so a hot reload (e.g. after adding a migration) migrates the
// connection that survived on globalThis.
let migrated = false;

/** Shared SQLite connection (survives dev hot reloads). */
export function db(): DatabaseSync {
  if (!globalForDb.emailButlerDb) {
    const dir = path.resolve(env().SQLITE_DIR);
    mkdirSync(dir, { recursive: true });
    const database = new DatabaseSync(path.join(dir, "email-butler.db"));
    database.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    globalForDb.emailButlerDb = database;
  }
  if (!migrated) {
    migrate(globalForDb.emailButlerDb);
    migrated = true;
  }
  return globalForDb.emailButlerDb;
}
