"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { type TriageState, triageAction } from "@/app/mail/[id]/actions";
import type { Category } from "@/lib/categorization/prompt";
import { messageHref } from "@/lib/mail/href";

export type TriageOptionsProps = {
  messageId: string;
  category: Category;
  /** Spam/marketing/notification the user chose to process as a regular email. */
  kept: boolean;
  hasSender: boolean;
  onUnsubscribeList: boolean;
  doneFolderConfigured: boolean;
};

const BUTTON =
  "rounded-lg px-3 py-2 text-sm font-medium shadow-sm disabled:opacity-50";
const PRIMARY = `${BUTTON} bg-foreground text-background`;
const SECONDARY = `${BUTTON} border border-border bg-surface`;
const BAR = "flex flex-col gap-2 px-3 pt-2";
const ROW = "flex flex-wrap gap-2";

const PENDING_LABEL: Record<string, string> = {
  trash: "Moving to trash…",
  done: "Moving to Done…",
  keep: "Showing the email…",
  unkeep: "Hiding the email…",
};

/**
 * Action bar above the bottom navigation: Read & Done / Trash for every
 * email; spam/marketing/notification also get the unsubscribe list and
 * "Process as regular". The server action does the Graph calls.
 */
export function TriageOptions({
  messageId,
  category,
  kept,
  hasSender,
  onUnsubscribeList,
  doneFolderConfigured,
}: TriageOptionsProps) {
  const [state, formAction, pending] = useActionState<TriageState, FormData>(
    triageAction,
    { error: null },
  );
  const [clicked, setClicked] = useState<string | null>(null);

  const button = (action: string, label: string, className: string) => (
    <button
      type="submit"
      name="action"
      value={action}
      disabled={pending}
      onClick={() => setClicked(action)}
      className={className}
    >
      {label}
    </button>
  );

  const trashFirst = !kept && (category === "spam" || category === "marketing");
  const trash = button("trash", "🗑 Trash", PRIMARY);
  const done = doneFolderConfigured ? (
    button("done", "✓ Read & Done", PRIMARY)
  ) : (
    <Link
      href={`/settings?returnTo=${encodeURIComponent(messageHref(messageId))}`}
      className={SECONDARY}
    >
      Set up Done folder
    </Link>
  );

  // Everything optional sits *above* the buttons: the bar sticks to the
  // bottom, so extra rows grow upwards and the buttons never move.
  return (
    <form action={formAction} className={BAR}>
      <input type="hidden" name="messageId" value={messageId} />
      {state.error && !pending ? (
        <p
          role="alert"
          className="text-xs font-semibold text-red-700 dark:text-red-300"
        >
          {state.error}
        </p>
      ) : null}
      {pending && clicked ? (
        <p role="status" className="text-xs text-muted">
          {PENDING_LABEL[clicked]}
        </p>
      ) : null}
      {kept ? (
        <p className="text-xs text-muted">
          You chose to process this as a regular email.
        </p>
      ) : category !== "regular" && onUnsubscribeList ? (
        <p className="text-xs text-muted">
          ✓ Sender is on your{" "}
          <Link href="/unsubscribe" className="underline">
            unsubscribe list
          </Link>
          .
        </p>
      ) : category !== "regular" && hasSender ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="unsubscribe"
            className="size-5 accent-current"
          />
          <span>
            Add sender to unsubscribe list
            {category === "spam" ? (
              <span className="text-xs text-muted">
                {" "}
                (unsubscribing from spam can confirm your address)
              </span>
            ) : null}
          </span>
        </label>
      ) : null}
      {/* The likely action is always leftmost, so the pointer can stay put:
          Trash for spam/marketing, Read & Done for everything else. */}
      <div className={ROW}>
        {trashFirst ? trash : done}
        {trashFirst ? done : trash}
        {kept
          ? button("unkeep", "Undo", SECONDARY)
          : category !== "regular"
            ? button("keep", "Process as regular", SECONDARY)
            : null}
      </div>
    </form>
  );
}

/** Same footprint as the buttons row while the categorization is pending. */
export function TriageOptionsPlaceholder() {
  return (
    <div className={BAR} aria-hidden="true">
      <div className={ROW}>
        <button type="button" disabled className={PRIMARY}>
          ✓ Read &amp; Done
        </button>
        <button type="button" disabled className={PRIMARY}>
          🗑 Trash
        </button>
      </div>
    </div>
  );
}
