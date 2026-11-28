"use client";

import { useState } from "react";

/**
 * Copies the value of a textarea. The Clipboard API needs a secure context, which
 * plain-http Tailscale hosts are not, so it falls back to select + execCommand.
 */
export function CopyButton({ targetId }: { targetId: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const field = document.getElementById(targetId);
    if (!(field instanceof HTMLTextAreaElement)) return;
    try {
      await navigator.clipboard.writeText(field.value);
    } catch {
      field.select();
      document.execCommand("copy");
    }
    setCopied(true);
  };
  return (
    <button
      type="button"
      onClick={copy}
      className="rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
    >
      {copied ? "Copied ✓" : "Copy Markdown"}
    </button>
  );
}
