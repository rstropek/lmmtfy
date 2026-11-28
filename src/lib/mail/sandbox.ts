/**
 * Builds the srcdoc for rendering an untrusted email body inside
 * <iframe sandbox="allow-popups allow-popups-to-escape-sandbox">.
 * The CSP blocks scripts and all remote content (tracking pixels, fonts, CSS);
 * only inline styles and data: images are allowed.
 */
export const EMAIL_CSP =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; form-action 'none'";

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
      ? body.content
      : `<pre style="white-space:pre-wrap;font:inherit;margin:0">${escapeHtml(body.content)}</pre>`;
  // Our <head> comes first, so its CSP and <base> win even if the email
  // contains its own <html>/<head> (the parser folds those into ours / the body).
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${EMAIL_CSP}"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank"><style>html{background:#fff;color:#111}body{margin:12px;font-family:system-ui,sans-serif;font-size:15px;line-height:1.45;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}</style></head><body>${content}</body></html>`;
}
