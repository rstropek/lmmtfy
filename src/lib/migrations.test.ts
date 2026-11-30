import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { migrate, migrations } from "./migrations";

describe("migration 4", () => {
  it("drops cached regular categorizations so notifications get re-detected", () => {
    const database = new DatabaseSync(":memory:");
    for (const sql of migrations.slice(0, 3)) database.exec(sql);
    database.exec("PRAGMA user_version = 3");
    database.exec(
      "INSERT INTO users (id, name, email, token_cache, updated_at) VALUES ('u', 'U', 'u@example.com', '{}', 0)",
    );
    const insert = database.prepare(
      "INSERT INTO message_categorizations (user_id, message_id, category, confidence, reason, model, created_at) VALUES ('u', ?, ?, 1, 'r', 'm', 0)",
    );
    insert.run("a", "regular");
    insert.run("b", "spam");
    migrate(database);
    const ids = database
      .prepare("SELECT message_id FROM message_categorizations")
      .all()
      .map((r) => (r as { message_id: string }).message_id);
    expect(ids).toEqual(["b"]);
  });
});

describe("migrate", () => {
  it("applies all migrations and is idempotent", () => {
    const database = new DatabaseSync(":memory:");
    migrate(database);
    migrate(database);
    const { user_version } = database.prepare("PRAGMA user_version").get() as {
      user_version: number;
    };
    expect(user_version).toBe(migrations.length);
    const tables = database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
      )
      .all()
      .map((r) => (r as { name: string }).name);
    expect(tables).toEqual(
      expect.arrayContaining([
        "agent_runs",
        "auth_requests",
        "message_categorizations",
        "sender_notes",
        "sessions",
        "unsubscribe_list",
        "user_settings",
        "users",
      ]),
    );
    expect(tables).not.toContain("message_analyses");
  });
});
