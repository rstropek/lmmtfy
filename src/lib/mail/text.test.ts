import { describe, expect, it } from "vitest";
import { bodyToText, decodeEntities, excerpt, htmlToText } from "./text";

describe("htmlToText", () => {
  it("drops head, styles, scripts and comments", () => {
    const html =
      "<html><head><title>T</title><style>p{color:red}</style></head><body><!-- x --><script>alert(1)</script><p>Hello</p></body></html>";
    expect(htmlToText(html)).toBe("Hello");
  });

  it("keeps block structure as line breaks", () => {
    expect(htmlToText("<p>One</p><p>Two<br>Three</p>")).toBe("One\nTwo\nThree");
  });

  it("keeps only unsubscribe-like link targets", () => {
    const html =
      '<a href="https://track.example/c?id=1">Shop now</a> <a href="https://x.example/u?a=1&amp;b=2">Abmelden</a>';
    expect(htmlToText(html)).toBe(
      "Shop now Abmelden (https://x.example/u?a=1&b=2)",
    );
  });

  it("decodes entities and removes invisible preheader padding", () => {
    expect(htmlToText("Gr&uuml;&szlig;e&nbsp;&#8203;&#x200C;&#8364;")).toBe(
      "Grüße €",
    );
  });
});

describe("decodeEntities", () => {
  it("leaves unknown entities untouched", () => {
    expect(decodeEntities("&bogus; &amp;")).toBe("&bogus; &");
  });
});

describe("bodyToText", () => {
  it("normalizes plain text bodies", () => {
    expect(
      bodyToText({ contentType: "text", content: "  a  \n\n\n\n b " }),
    ).toBe("a\n\nb");
  });
});

describe("excerpt", () => {
  it("returns short text unchanged", () => {
    expect(excerpt("abc", 10)).toBe("abc");
  });

  it("keeps head and tail of long text", () => {
    const text = `${"h".repeat(100)}${"m".repeat(100)}${"t".repeat(100)}`;
    const result = excerpt(text, 40);
    expect(result.startsWith("h".repeat(30))).toBe(true);
    expect(result.endsWith("t".repeat(10))).toBe(true);
    expect(result).toContain("[…]");
    expect(result).not.toContain("m");
  });
});
