/** The untrusted body (srcdoc from `buildEmailDocument`) in a sandboxed iframe. */
export function EmailFrame({ srcDoc }: { srcDoc: string }) {
  return (
    <iframe
      title="Email body"
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      srcDoc={srcDoc}
      className="min-h-[60vh] w-full flex-1 bg-white"
    />
  );
}
