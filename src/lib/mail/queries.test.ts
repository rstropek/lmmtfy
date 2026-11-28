import { describe, expect, it } from "vitest";
import {
  messageQuery,
  neighborQuery,
  newerCountQuery,
  newestMessageQuery,
  pickNeighbor,
  sameSecondNewerCount,
} from "./queries";

const decode = (q: string) => decodeURIComponent(q);

describe("mail queries", () => {
  it("fetches the newest inbox message id", () => {
    expect(decode(newestMessageQuery())).toBe(
      "/me/mailFolders/inbox/messages?$select=id&$orderby=receivedDateTime desc&$top=1",
    );
  });

  it("queries older candidates up to the end of the current second", () => {
    const q = decode(neighborQuery("older", "2026-11-23T09:00:00Z"));
    expect(q).toContain("$filter=receivedDateTime lt 2026-11-23T09:00:01Z");
    expect(q).toContain("$orderby=receivedDateTime desc");
    expect(q).toContain("$select=id,receivedDateTime");
  });

  it("queries newer candidates from the start of the current second", () => {
    const q = decode(neighborQuery("newer", "2026-11-23T09:00:00.700Z"));
    expect(q).toContain("$filter=receivedDateTime ge 2026-11-23T09:00:00Z");
    expect(q).toContain("$orderby=receivedDateTime asc");
  });

  it("counts messages from later seconds for the position", () => {
    const q = decode(newerCountQuery("2026-11-23T09:00:00Z"));
    expect(q).toContain("$count=true");
    expect(q).toContain("receivedDateTime ge 2026-11-23T09:00:01Z");
  });

  it("encodes message ids in the path", () => {
    expect(messageQuery("AA/b+c=")).toMatch(/^\/me\/messages\/AA%2Fb%2Bc%3D\?/);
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
});
