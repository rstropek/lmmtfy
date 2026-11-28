"use client";

import Link from "next/link";
import { type MouseEvent, useActionState, useState } from "react";
import { type TriageState, triageAction } from "@/app/mail/[id]/actions";
import type { Category } from "@/lib/categorization/prompt";
import { messageHref, senderHref } from "@/lib/mail/href";

export type TriageOptionsProps = {
  messageId: string;
  category: Category;
  /** Spam/marketing/notification the user chose to process as a regular email. */
  kept: boolean;
  /** Sender address, if the email has one (unsubscribe list, sender review). */
  senderAddress: string | null;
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
  senderAddress,
  onUnsubscribeList,
  doneFolderConfigured,
}: TriageOptionsProps) {
  const [state, formAction, pending] = useActionState<TriageState, FormData>(
    triageAction,
    { error: null },
  );
  const [clicked, setClicked] = useState<string | null>(null);

  const button = (
    action: string,
    label: string,
    className: string,
    onClick?: (e: MouseEvent<HTMLButtonElement>) => void,
  ) => (
    <button
      type="submit"
      name="action"
      value={action}
      disabled={pending}
      onClick={(e) => {
        setClicked(action);
        onClick?.(e);
      }}
      className={className}
    >
      {label}
    </button>
  );

  const trashFirst = !kept && (category === "spam" || category === "marketing");
  // Trashing marketing from a sender on (or going onto) the unsubscribe list:
  // offer to review the sender's other recent emails in a new tab. Opened
  // right in the click handler, or the popup blocker steps in.
  const offerSenderReview = (e: MouseEvent<HTMLButtonElement>) => {
    if (category !== "marketing" || !senderAddress) return;
    const box = e.currentTarget.form?.elements.namedItem("unsubscribe");
    const listed =
      onUnsubscribeList || (box instanceof HTMLInputElement && box.checked);
    if (
      listed &&
      window.confirm(
        `Also review all emails from ${senderAddress} of the last 6 months? They open in a new tab.`,
      )
    ) {
      window.open(senderHref(senderAddress), "_blank", "noopener");
    }
  };
  const trash = button("trash", "🗑 Trash", PRIMARY, offerSenderReview);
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
      ) : category !== "regular" && senderAddress ? (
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
