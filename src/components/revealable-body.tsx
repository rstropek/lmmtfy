"use client";

import { useState } from "react";
import type { TriageCategory } from "@/components/categorization-view";
import { EmailFrame } from "@/components/email-frame";
import { HiddenBody } from "@/components/hidden-body";

/** Hidden spam/marketing body that the user can look at without changing its triage state. */
export function RevealableBody({
  srcDoc,
  category,
}: {
  srcDoc: string;
  category: TriageCategory;
}) {
  const [shown, setShown] = useState(false);
  if (shown) return <EmailFrame srcDoc={srcDoc} />;
  return (
    <HiddenBody>
      <p>Content hidden because this looks like {category}.</p>
      <button
        type="button"
        onClick={() => setShown(true)}
        className="rounded-lg border border-border bg-surface px-4 py-2 font-medium text-accent shadow-sm"
      >
        Show email
      </button>
    </HiddenBody>
  );
}
