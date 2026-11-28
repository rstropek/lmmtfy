import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { migrate } from "@/lib/migrations";
import { getSetting, setSetting } from "./settings";

it("stores, overwrites and removes per-user settings", () => {
  const database = new DatabaseSync(":memory:");
  migrate(database);
  database.exec(
    "INSERT INTO users (id, name, email, token_cache, updated_at) VALUES ('u', 'U', 'u@x', '{}', 0), ('v', 'V', 'v@x', '{}', 0)",
  );
  expect(getSetting(database, "u", "doneFolderId")).toBeNull();
  setSetting(database, "u", "doneFolderId", "A");
  setSetting(database, "u", "doneFolderId", "B");
  expect(getSetting(database, "u", "doneFolderId")).toBe("B");
  expect(getSetting(database, "v", "doneFolderId")).toBeNull();
  setSetting(database, "u", "doneFolderId", null);
  expect(getSetting(database, "u", "doneFolderId")).toBeNull();
});
