import { describe, expect, it } from "vitest";
import { sanitizeEmailHtml } from "./sanitize";

describe("sanitizeEmailHtml", () => {
  it("forces every link into a new tab without opener or referrer", () => {
    const html = sanitizeEmailHtml(
      '<a href="https://x.example" target="_self" ping="https://p.example">a</a><map name="m"><area href="https://y.example" target="frame"></map>',
    );
    expect(html).toBe(
      '<a href="https://x.example" target="_blank" rel="noopener noreferrer">a</a><map name="m"><area href="https://y.example" target="_blank" rel="noopener noreferrer" /></map>',
    );
  });

  it("drops navigation, leak and embedding elements", () => {
    const html = sanitizeEmailHtml(
      '<head><title>T</title><meta http-equiv="refresh" content="0;url=https://e.example"><link rel="preconnect" href="https://e.example"><base href="https://e.example"></head><form action="https://e.example"><input name="p"></form><iframe src="https://e.example"></iframe><object data="https://e.example"></object><script>x()</script><p>ok</p>',
    );
    expect(html).toBe("<p>ok</p>");
  });

  it("drops script URLs but keeps email layout and styles", () => {
    const html = sanitizeEmailHtml(
      '<style>td > p { color: red }</style><table cellpadding="0" bgcolor="#eee"><tr><td align="center" style="padding:4px"><font color="red">x</font><a href="javascript:alert(1)">j</a></td></tr></table><img src="data:image/png;base64,AA" alt="" width="10">',
    );
    expect(html).toContain("<style>td > p { color: red }</style>");
    expect(html).toContain('<table cellpadding="0" bgcolor="#eee">');
    expect(html).toContain('<td align="center" style="padding:4px">');
    expect(html).toContain('<font color="red">x</font>');
    expect(html).not.toContain("javascript:");
    expect(html).toContain(
      '<img src="data:image/png;base64,AA" alt="" width="10" />',
    );
  });
});
