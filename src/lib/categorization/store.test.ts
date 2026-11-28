import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { migrate } from "@/lib/migrations";
import {
  type Categorization,
  deleteCategorization,
  readCategorization,
  setKept,
  writeCategorization,
} from "./store";

const value: Categorization = {
  category: "marketing",
  confidence: 0.9,
  reason: "Newsletter",
  unsubscribe: "https://x.example/u",
  model: "gpt-6-luna",
  createdAt: 1,
  keptAt: null,
};

describe("categorization store", () => {
  let database: DatabaseSync;
  beforeEach(() => {
    database = new DatabaseSync(":memory:");
    migrate(database);
    database
      .prepare(
        "INSERT INTO users (id, name, email, token_cache, updated_at) VALUES ('u', 'U', 'u@example.com', '{}', 0)",
      )
      .run();
  });

  it("round-trips and overwrites per user + message", () => {
    expect(readCategorization(database, "u", "m")).toBeNull();
    writeCategorization(database, "u", "m", value);
    expect(readCategorization(database, "u", "m")).toEqual(value);
    writeCategorization(database, "u", "m", { ...value, category: "spam" });
    expect(readCategorization(database, "u", "m")?.category).toBe("spam");
  });

  it("treats unknown categories as a cache miss", () => {
    writeCategorization(database, "u", "m", value);
    database.exec("UPDATE message_categorizations SET category = 'other'");
    expect(readCategorization(database, "u", "m")).toBeNull();
  });

  it("records and undoes 'process as regular'", () => {
    writeCategorization(database, "u", "m", value);
    setKept(database, "u", "m", 42);
    expect(readCategorization(database, "u", "m")?.keptAt).toBe(42);
    setKept(database, "u", "m", null);
    expect(readCategorization(database, "u", "m")?.keptAt).toBeNull();
  });

  it("deletes the row of a moved message", () => {
    writeCategorization(database, "u", "m", value);
    deleteCategorization(database, "u", "m");
    expect(readCategorization(database, "u", "m")).toBeNull();
  });
});
