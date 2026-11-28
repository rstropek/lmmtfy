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

  it("sanitizes HTML bodies and adds the leak-prevention metas", () => {
    const doc = buildEmailDocument({
      contentType: "html",
      content:
        '<base href="https://evil.example/"><meta name="referrer" content="unsafe-url"><link rel="dns-prefetch" href="//t.evil.example"><a href="https://x.example" target="_self" referrerpolicy="unsafe-url">x</a>',
    });
    expect(doc).not.toContain("evil.example");
    expect(doc).not.toContain("unsafe-url");
    expect(doc).toContain(
      '<a href="https://x.example" target="_blank" rel="noopener noreferrer">x</a>',
    );
    expect(doc).toContain('<meta name="referrer" content="no-referrer">');
    expect(doc).toContain(
      '<meta http-equiv="x-dns-prefetch-control" content="off">',
    );
  });

  it("blocks scripts and remote content", () => {
    expect(EMAIL_CSP).toContain("default-src 'none'");
    expect(EMAIL_CSP).toContain("base-uri 'none'");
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
