/**
 * Builds the srcdoc for rendering an untrusted email body inside
 * <iframe sandbox="allow-popups allow-popups-to-escape-sandbox">.
 * The CSP blocks scripts and all remote content (tracking pixels, fonts, CSS);
 * only inline styles and data: images are allowed. HTML bodies are sanitized
 * first (`sanitizeEmailHtml`), mainly so that no link can navigate the frame.
 */
import { sanitizeEmailHtml } from "@/lib/mail/sanitize";

export const EMAIL_CSP =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildEmailDocument(body: {
  contentType: "html" | "text";
  content: string;
}): string {
  const content =
    body.contentType === "html"
      ? sanitizeEmailHtml(body.content)
      : `<pre style="white-space:pre-wrap;font:inherit;margin:0">${escapeHtml(body.content)}</pre>`;
  // Our <head> comes first, so its CSP and <base> win even if sanitizing ever
  // missed something (the parser folds a second <html>/<head> into ours / the body).
  // no-referrer + dns-prefetch off: links don't leak the /mail/<id> URL, and
  // link hosts aren't resolved just by opening the email (read tracking).
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${EMAIL_CSP}"><meta name="referrer" content="no-referrer"><meta http-equiv="x-dns-prefetch-control" content="off"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank"><style>html{background:#fff;color:#111}body{margin:12px;font-family:system-ui,sans-serif;font-size:15px;line-height:1.45;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}</style></head><body>${content}</body></html>`;
}
