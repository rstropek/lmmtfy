import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { migrate, migrations } from "./migrations";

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
        "auth_requests",
        "message_categorizations",
        "sessions",
        "unsubscribe_list",
        "user_settings",
        "users",
      ]),
    );
  });
});
