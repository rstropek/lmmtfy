import { describe, expect, it } from "vitest";
import { buildEmailDocument, EMAIL_CSP, escapeHtml } from "./sandbox";

describe("buildEmailDocument", () => {
  it("puts the CSP first in the head so it applies to the email", () => {
    const doc = buildEmailDocument({
      contentType: "html",
      content:
        '<html><head><meta http-equiv="refresh" content="0"></head><body>Hi</body></html>',
    });
    const cspIndex = doc.indexOf(EMAIL_CSP);
    expect(cspIndex).toBeGreaterThan(0);
    expect(cspIndex).toBeLessThan(doc.indexOf("<body>"));
    expect(doc).toContain('<base target="_blank">');
  });

  it("blocks scripts and remote content", () => {
    expect(EMAIL_CSP).toContain("default-src 'none'");
    expect(EMAIL_CSP).not.toMatch(/script-src/);
    expect(EMAIL_CSP).not.toMatch(/https?:/);
  });

  it("escapes plain-text bodies", () => {
    const doc = buildEmailDocument({
      contentType: "text",
      content: "<b>a</b> & b",
    });
    expect(doc).toContain("&lt;b&gt;a&lt;/b&gt; &amp; b");
    expect(doc).toContain("<pre");
  });

  it("escapes quotes", () => {
    expect(escapeHtml(`"'`)).toBe("&quot;&#39;");
  });
});
