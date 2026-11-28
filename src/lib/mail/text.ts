/**
 * Plain-text extraction from untrusted email bodies, for feeding them to an LLM.
 * Not meant for display. Keeps links only where they look like
 * unsubscribe/preference links, because marketing mails contain dozens of long
 * tracking URLs that would only waste tokens.
 */

const UNSUBSCRIBE_HINT =
  /unsubscribe|opt[\s-]?out|abmelden|abbestellen|austragen|newsletter|preferences|einstellungen/i;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  auml: "ä",
  ouml: "ö",
  uuml: "ü",
  Auml: "Ä",
  Ouml: "Ö",
  Uuml: "Ü",
  szlig: "ß",
  euro: "€",
  copy: "©",
  reg: "®",
  hellip: "…",
  ndash: "–",
  mdash: "—",
  zwnj: "",
  zwj: "",
};

export function decodeEntities(value: string): string {
  return value.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (match, entity: string) => {
      if (entity[0] === "#") {
        const code =
          entity[1] === "x" || entity[1] === "X"
            ? Number.parseInt(entity.slice(2), 16)
            : Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(code) && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      }
      return NAMED_ENTITIES[entity] ?? match;
    },
  );
}

export function htmlToText(html: string): string {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(
      /<a\b[^>]*?href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a\s*>/gi,
      (_m, _q, href: string, inner: string) => {
        const label = inner.replace(/<[^>]*>/g, "").trim();
        return UNSUBSCRIBE_HINT.test(label) || UNSUBSCRIBE_HINT.test(href)
          ? `${label} (${decodeEntities(href)})`
          : label;
      },
    )
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|table|blockquote)\s*>/gi, "\n")
    .replace(/<(td|th)\b[^>]*>/gi, " ")
    .replace(/<[^>]*>/g, "");
  return normalizeWhitespace(decodeEntities(text));
}

export function normalizeWhitespace(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/\u200b|\u200c|\u200d|\u034f|\ufeff/g, "")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function bodyToText(body: {
  contentType: "html" | "text";
  content: string;
}): string {
  return body.contentType === "html"
    ? htmlToText(body.content)
    : normalizeWhitespace(body.content);
}

/**
 * Shortens `text` to about `max` characters, keeping the start and the end
 * (newsletters put unsubscribe instructions in the footer).
 */
export function excerpt(text: string, max: number): string {
  if (text.length <= max) return text;
  const tail = Math.floor(max / 4);
  const head = max - tail;
  return `${text.slice(0, head)}\n[…]\n${text.slice(-tail)}`;
}
