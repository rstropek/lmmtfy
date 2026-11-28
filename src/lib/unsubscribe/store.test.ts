import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { migrate } from "@/lib/migrations";
import { unsubscribeMarkdown } from "./markdown";
import {
  addToUnsubscribeList,
  clearUnsubscribe,
  countUnsubscribe,
  isOnUnsubscribeList,
  listUnsubscribe,
  type UnsubscribeEntry,
} from "./store";

const entry: UnsubscribeEntry = {
  senderAddress: "News@Shop.example",
  senderName: "Shop News",
  instructions: "https://shop.example/unsubscribe",
  subject: "50% off\neverything",
  addedAt: 10,
};

describe("unsubscribe list", () => {
  let database: DatabaseSync;
  beforeEach(() => {
    database = new DatabaseSync(":memory:");
    migrate(database);
    database.exec(
      "INSERT INTO users (id, name, email, token_cache, updated_at) VALUES ('u', 'U', 'u@x', '{}', 0)",
    );
  });

  it("keeps one entry per sender address, case-insensitively", () => {
    addToUnsubscribeList(database, "u", entry);
    addToUnsubscribeList(database, "u", {
      ...entry,
      senderAddress: "news@shop.example",
      instructions: null,
      subject: "New subject",
      addedAt: 20,
    });
    expect(countUnsubscribe(database, "u")).toBe(1);
    expect(isOnUnsubscribeList(database, "u", "NEWS@shop.example")).toBe(true);
    expect(listUnsubscribe(database, "u")).toEqual([
      {
        senderAddress: "news@shop.example",
        senderName: "Shop News",
        // A later add without instructions keeps the known ones.
        instructions: "https://shop.example/unsubscribe",
        subject: "New subject",
        addedAt: 20,
      },
    ]);
  });

  it("reset only removes entries the user saw in the export", () => {
    addToUnsubscribeList(database, "u", entry);
    addToUnsubscribeList(database, "u", {
      ...entry,
      senderAddress: "later@x.example",
      addedAt: 30,
    });
    expect(clearUnsubscribe(database, "u", 15)).toBe(1);
    expect(listUnsubscribe(database, "u").map((e) => e.senderAddress)).toEqual([
      "later@x.example",
    ]);
  });
});

describe("unsubscribeMarkdown", () => {
  it("lists senders with instructions and an untrusted-data warning", () => {
    const md = unsubscribeMarkdown(
      [
        { ...entry, senderAddress: "news@shop.example" },
        {
          senderAddress: "x@y.example",
          senderName: "x@y.example",
          instructions: null,
          subject: null,
          addedAt: 0,
        },
      ],
      new Date("2026-11-28T12:00:00Z"),
    );
    expect(md).toContain("# Newsletters to unsubscribe");
    expect(md).toContain("Exported 2026-11-28, 2 senders.");
    expect(md).toContain("untrusted data");
    expect(md).toContain("## Shop News <news@shop.example>");
    expect(md).toContain("- Example subject: 50% off everything");
    expect(md).toContain(
      "- How to unsubscribe: https://shop.example/unsubscribe",
    );
    expect(md).toContain("## x@y.example\n");
    expect(md).toContain("- How to unsubscribe: unknown");
  });
});
