import sanitizeHtml from "sanitize-html";

/**
 * Allow-list sanitizer for untrusted email HTML, applied before the body goes
 * into the sandboxed iframe. The sandbox and the CSP in `buildEmailDocument`
 * already block scripts, forms and remote content; this closes what they
 * cannot:
 * - links with `target="_self"` (or named targets) would navigate the frame
 *   itself to a remote page, which no longer has our CSP → every link gets
 *   `target="_blank" rel="noopener noreferrer"`;
 * - `<base>`, `<meta>` (referrer policy, refresh), `<link>` (dns-prefetch,
 *   preconnect, stylesheets), `<form>`, `<iframe>`, `<object>`, SVG and
 *   `referrerpolicy`/`ping` attributes are dropped.
 */
const EMAIL_TAGS = [
  ...sanitizeHtml.defaults.allowedTags,
  "img",
  "style",
  "font",
  "center",
  "big",
  "strike",
  "tt",
  "del",
  "ins",
  "map",
  "area",
];

const COMMON_ATTRIBUTES = [
  "style",
  "class",
  "id",
  "align",
  "valign",
  "bgcolor",
  "background",
  "width",
  "height",
  "border",
  "cellpadding",
  "cellspacing",
  "color",
  "face",
  "size",
  "dir",
  "lang",
  "title",
  "role",
  "colspan",
  "rowspan",
  "nowrap",
  "span",
  "start",
  "type",
];

const LINK_ATTRIBUTES = { target: "_blank", rel: "noopener noreferrer" };

function forceNewTab(tagName: string, attribs: sanitizeHtml.Attributes) {
  return { tagName, attribs: { ...attribs, ...LINK_ATTRIBUTES } };
}

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: EMAIL_TAGS,
  allowVulnerableTags: true, // <style>: scripts are blocked by sandbox + CSP
  allowedAttributes: {
    "*": COMMON_ATTRIBUTES,
    a: ["href", "name", "target", "rel"],
    area: ["href", "shape", "coords", "alt", "target", "rel"],
    img: ["src", "alt", "usemap"],
    map: ["name"],
  },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesByTag: { img: ["data", "cid", "http", "https"] },
  // Style values are harmless inside the sandbox (remote url() is blocked by
  // the CSP); parsing them with postcss would only cost time.
  parseStyleAttributes: false,
  nonTextTags: ["script", "style", "textarea", "option", "title", "noscript"],
  transformTags: { a: forceNewTab, area: forceNewTab },
};

export function sanitizeEmailHtml(html: string): string {
  return sanitizeHtml(html, OPTIONS);
}
