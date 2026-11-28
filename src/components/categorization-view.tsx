import type { Category } from "@/lib/categorization/prompt";
import type { Categorization } from "@/lib/categorization/store";

const STYLES: Record<
  Category,
  { label: string; hint?: string; icon: string; box: string }
> = {
  spam: {
    label: "Spam",
    hint: "unsolicited or deceptive",
    icon: "⛔",
    box: "border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/50 dark:text-red-100",
  },
  marketing: {
    label: "Marketing",
    hint: "newsletter or promotion",
    icon: "📣",
    box: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100",
  },
  notification: {
    label: "Notification",
    hint: "automated, nothing to do after reading",
    icon: "🔔",
    box: "border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-100",
  },
  regular: {
    label: "Regular email",
    icon: "✉️",
    box: "border-border bg-surface text-foreground",
  },
};

export const CATEGORIZATION_BOX = "border-b px-4 py-2 text-sm";

/** Categories with the full triage options (unsubscribe list, process as regular). */
export type TriageCategory = Exclude<Category, "regular">;

/** Needs triage: not regular, and the user has not chosen "process as regular". */
export function needsTriage(result: Categorization): boolean {
  return result.category !== "regular" && result.keptAt === null;
}

/**
 * Spam/marketing bodies stay hidden until "Show email"; notifications are shown
 * because reading them is the point before filing them away.
 */
export function hidesBody(
  category: Category,
): category is "spam" | "marketing" {
  return category === "spam" || category === "marketing";
}

export function CategorizationView({ result }: { result: Categorization }) {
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
          {style.hint ? ` · ${style.hint}` : null} ·{" "}
          {Math.round(result.confidence * 100)}% sure
        </span>
      </p>
      <p className="break-words opacity-90">{result.reason}</p>
      {result.unsubscribe ? (
        <p className="text-xs break-all opacity-75">
          Unsubscribe: {result.unsubscribe}
        </p>
      ) : null}
    </section>
  );
}

/** Compact category label for lists. */
export function CategoryBadge({ category }: { category: Category }) {
  const style = STYLES[category];
  return (
    <span
      className={`inline-block shrink-0 rounded border px-1.5 py-0.5 text-xs font-medium ${style.box}`}
    >
      <span aria-hidden="true">{style.icon}</span> {style.label}
    </span>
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
