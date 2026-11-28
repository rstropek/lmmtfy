import type { ReactNode } from "react";
import type { Category } from "@/lib/categorization/prompt";
import type { Categorization } from "@/lib/categorization/store";

const STYLES: Record<Category, { label: string; icon: string; box: string }> = {
  spam: {
    label: "Spam",
    icon: "⛔",
    box: "border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/50 dark:text-red-100",
  },
  marketing: {
    label: "Marketing",
    icon: "📣",
    box: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100",
  },
  regular: {
    label: "Regular email",
    icon: "✉️",
    box: "border-border bg-surface text-foreground",
  },
};

export const CATEGORIZATION_BOX = "border-b px-4 py-2 text-sm";

/** Spam/marketing the user has not chosen to process as a regular email. */
export function isBulk(result: Categorization): boolean {
  return result.category !== "regular" && result.keptAt === null;
}

export function CategorizationView({
  result,
  children,
}: {
  result: Categorization;
  /** Options shown below the explanation (triage form). */
  children?: ReactNode;
}) {
  const style = STYLES[result.category];
  return (
    <section
      className={`${CATEGORIZATION_BOX} space-y-0.5 ${style.box}`}
      aria-label="Butler categorization"
      data-category={result.category}
    >
      <p className="font-semibold">
        <span aria-hidden="true">{style.icon}</span> {style.label}
        <span className="font-normal opacity-75">
          {" "}
          · {Math.round(result.confidence * 100)}% sure
        </span>
      </p>
      <p className="break-words opacity-90">{result.reason}</p>
      {result.unsubscribe ? (
        <p className="text-xs break-all opacity-75">
          Unsubscribe: {result.unsubscribe}
        </p>
      ) : null}
      {children}
    </section>
  );
}

export function CategorizationPending() {
  return (
    <div
      className={`${CATEGORIZATION_BOX} animate-pulse border-border text-muted`}
      role="status"
    >
      Butler is categorizing this email…
    </div>
  );
}
