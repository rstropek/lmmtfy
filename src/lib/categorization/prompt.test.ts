import { describe, expect, it } from "vitest";
import {
  BODY_LIMIT,
  buildCategorizationPrompt,
  type CategorizationInput,
  clampConfidence,
  relevantHeaders,
} from "./prompt";

const message: CategorizationInput = {
  subject: "50% off",
  from: { emailAddress: { name: "Shop", address: "deals@shop.example" } },
  toRecipients: [{ emailAddress: { name: "", address: "me@example.com" } }],
  ccRecipients: [],
  receivedDateTime: "2026-11-28T10:00:00Z",
  body: { contentType: "html", content: "<p>Buy now</p>" },
};

describe("relevantHeaders", () => {
  it("keeps bulk/spam signal headers case-insensitively and truncates values", () => {
    const result = relevantHeaders([
      { name: "List-Unsubscribe", value: "<https://x.example/u>" },
      { name: "Received", value: "from somewhere" },
      { name: "X-Microsoft-Antispam", value: `BCL:7;${"x".repeat(1000)}` },
    ]);
    expect(result).toHaveLength(2);
    expect(result[0]).toBe("List-Unsubscribe: <https://x.example/u>");
    expect(result[1].length).toBeLessThan(450);
  });
});

describe("buildCategorizationPrompt", () => {
  it("renders envelope, headers and body text", () => {
    const prompt = buildCategorizationPrompt({
      ...message,
      headers: [{ name: "Precedence", value: "bulk" }],
    });
    expect(prompt).toContain("From: Shop <deals@shop.example>");
    expect(prompt).toContain("To: me@example.com");
    expect(prompt).not.toContain("Cc:");
    expect(prompt).toContain("Subject: 50% off");
    expect(prompt).toContain("Precedence: bulk");
    expect(prompt).toContain("<<<\nBuy now\n>>>");
  });

  it("limits the body size", () => {
    const prompt = buildCategorizationPrompt({
      ...message,
      body: { contentType: "text", content: "x".repeat(BODY_LIMIT * 3) },
    });
    expect(prompt.length).toBeLessThan(BODY_LIMIT + 500);
  });
});

describe("clampConfidence", () => {
  it("clamps to [0, 1]", () => {
    expect(clampConfidence(1.4)).toBe(1);
    expect(clampConfidence(-1)).toBe(0);
    expect(clampConfidence(Number.NaN)).toBe(0);
    expect(clampConfidence(0.7)).toBe(0.7);
  });
});
