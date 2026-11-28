"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { type TriageState, triageAction } from "@/app/mail/[id]/actions";
import type { TriageCategory } from "@/components/categorization-view";
import { messageHref } from "@/lib/mail/href";

export type TriageOptionsProps = {
  messageId: string;
  category: TriageCategory;
  /** The user already chose "process as regular email". */
  kept: boolean;
  hasSender: boolean;
  onUnsubscribeList: boolean;
  doneFolderConfigured: boolean;
};

const BUTTON =
  "rounded-lg px-3 py-2 text-sm font-medium shadow-sm disabled:opacity-50";
const PRIMARY = `${BUTTON} bg-foreground text-background`;
const SECONDARY = `${BUTTON} border border-current/30 bg-background/60`;

const PENDING_LABEL: Record<string, string> = {
  trash: "Moving to trash…",
  done: "Moving to Done…",
  keep: "Showing the email…",
  unkeep: "Hiding the email…",
};

/** Spam/marketing/notification decisions; the server action does the Graph calls. */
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

  return (
    <form action={formAction} className="space-y-2 pt-2">
      <input type="hidden" name="messageId" value={messageId} />
      {kept ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="opacity-90">
            You chose to process this as a regular email.
          </span>
          {button("unkeep", "Undo", SECONDARY)}
        </div>
      ) : (
        <>
          {onUnsubscribeList ? (
            <p className="text-xs opacity-90">
              ✓ Sender is on your{" "}
              <Link href="/unsubscribe" className="underline">
                unsubscribe list
              </Link>
              .
            </p>
          ) : hasSender ? (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="unsubscribe"
                className="size-5 accent-current"
              />
              <span>
                Add sender to unsubscribe list
                {category === "spam" ? (
                  <span className="text-xs opacity-75">
                    {" "}
                    (unsubscribing from spam can confirm your address)
                  </span>
                ) : null}
              </span>
            </label>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {/* A notification is usually filed away, spam/marketing thrown away. */}
            {category === "notification" ? (
              <>
                {done}
                {trash}
              </>
            ) : (
              <>
                {trash}
                {done}
              </>
            )}
            {button("keep", "Process as regular", SECONDARY)}
          </div>
        </>
      )}
      {pending && clicked ? (
        <p role="status" className="text-xs opacity-75">
          {PENDING_LABEL[clicked]}
        </p>
      ) : null}
      {state.error && !pending ? (
        <p role="alert" className="text-xs font-semibold">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
