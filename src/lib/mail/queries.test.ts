import { describe, expect, it } from "vitest";
import {
  mailFoldersQuery,
  messageQuery,
  neighborQuery,
  newerCountQuery,
  newestMessageQuery,
  pickNeighbor,
  pickNeighbors,
  sameSecondNewerCount,
  senderMessagesQuery,
} from "./queries";

describe("mailFoldersQuery", () => {
  it("lists top-level folders or the children of a folder", () => {
    expect(mailFoldersQuery().path).toBe("/me/mailFolders");
    expect(mailFoldersQuery("a/b=").path).toBe(
      "/me/mailFolders/a%2Fb%3D/childFolders",
    );
    expect(mailFoldersQuery().select).toContain("childFolderCount");
  });
});

describe("mail queries", () => {
  it("fetches the newest inbox message id", () => {
    expect(newestMessageQuery()).toEqual({
      path: "/me/mailFolders/inbox/messages",
      select: ["id"],
      orderby: "receivedDateTime desc",
      top: 1,
    });
  });

  it("queries older candidates up to the end of the current second", () => {
    const q = neighborQuery("older", "2026-11-23T09:00:00Z");
    expect(q.filter).toBe("receivedDateTime lt 2026-11-23T09:00:01Z");
    expect(q.orderby).toBe("receivedDateTime desc");
    expect(q.select).toEqual(["id", "receivedDateTime"]);
  });

  it("queries newer candidates from the start of the current second", () => {
    const q = neighborQuery("newer", "2026-11-23T09:00:00.700Z");
    expect(q.filter).toBe("receivedDateTime ge 2026-11-23T09:00:00Z");
    expect(q.orderby).toBe("receivedDateTime asc");
  });

  it("counts messages from later seconds for the position", () => {
    const q = newerCountQuery("2026-11-23T09:00:00Z");
    expect(q.count).toBe(true);
    expect(q.filter).toBe("receivedDateTime ge 2026-11-23T09:00:01Z");
  });

  it("encodes message ids in the path", () => {
    expect(messageQuery("AA/b+c=").path).toBe("/me/messages/AA%2Fb%2Bc%3D");
  });
});

describe("pickNeighbor", () => {
  const t = "2026-11-23T09:00:00Z";
  const current = { id: "m", receivedDateTime: t };

  it("never returns the current message (Graph matches it via sub-second precision)", () => {
    expect(pickNeighbor("newer", current, [current])).toBeNull();
    expect(pickNeighbor("older", current, [current])).toBeNull();
  });

  it("picks the closest message in another second", () => {
    const newer = [
      current,
      { id: "a", receivedDateTime: "2026-11-23T09:00:05Z" },
      { id: "b", receivedDateTime: "2026-11-23T09:00:02Z" },
    ];
    expect(pickNeighbor("newer", current, newer)).toBe("b");
    const older = [
      current,
      { id: "c", receivedDateTime: "2026-11-23T08:59:58Z" },
      { id: "d", receivedDateTime: "2026-11-23T08:59:59Z" },
    ];
    expect(pickNeighbor("older", current, older)).toBe("d");
  });

  it("orders messages within the same second by id, consistently in both directions", () => {
    const group = ["a", "m", "z"].map((id) => ({ id, receivedDateTime: t }));
    // Newest first: z, m, a
    expect(pickNeighbor("newer", current, group)).toBe("z");
    expect(pickNeighbor("older", current, group)).toBe("a");
    expect(pickNeighbor("older", group[2], group)).toBe("m");
    expect(pickNeighbor("newer", group[0], group)).toBe("m");
  });

  it("adds same-second messages that sort first to the position", () => {
    const group = ["a", "m", "z"].map((id) => ({ id, receivedDateTime: t }));
    expect(sameSecondNewerCount(current, group)).toBe(1);
    expect(sameSecondNewerCount(group[2], group)).toBe(0);
  });

  it("lists the next few messages in order across seconds", () => {
    const older = [
      { id: "x", receivedDateTime: "2026-11-23T08:59:50Z" },
      { id: "a", receivedDateTime: t },
      current,
      { id: "d", receivedDateTime: "2026-11-23T08:59:59Z" },
      { id: "c", receivedDateTime: "2026-11-23T08:59:58Z" },
    ];
    expect(pickNeighbors("older", current, older, 3)).toEqual(["a", "d", "c"]);
    expect(pickNeighbors("older", current, older, 10)).toEqual([
      "a",
      "d",
      "c",
      "x",
    ]);
  });
});

describe("senderMessagesQuery", () => {
  it("filters the inbox by date first, then sender, newest first", () => {
    const q = senderMessagesQuery(
      "o'brien@shop.example",
      new Date("2026-05-28T10:00:00.123Z"),
    );
    expect(q.path).toBe("/me/mailFolders/inbox/messages");
    expect(q.filter).toBe(
      "receivedDateTime ge 2026-05-28T10:00:00Z and from/emailAddress/address eq 'o''brien@shop.example'",
    );
    expect(q.orderby).toBe("receivedDateTime desc");
  });
});
