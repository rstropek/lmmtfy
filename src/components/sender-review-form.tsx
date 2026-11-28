"use client";

import { type ReactNode, useActionState, useRef, useState } from "react";
import {
  type BulkState,
  bulkTrashAction,
} from "@/app/sender/[address]/actions";

const BUTTON =
  "rounded-lg px-3 py-2 text-sm font-medium shadow-sm disabled:opacity-50";

/**
 * Wraps the streamed rows (server components with `<input name="ids"
 * data-category>`), so selection works on the DOM: rows that are still being
 * categorized can be selected by hand, and "Select all marketing" picks
 * whatever has been categorized so far.
 */
export function SenderReviewForm({
  returnTo,
  children,
}: {
  returnTo: string;
  children: ReactNode;
}) {
  const [state, formAction, pending] = useActionState<BulkState, FormData>(
    bulkTrashAction,
    { message: null, error: null },
  );
  const form = useRef<HTMLFormElement>(null);
  const [selected, setSelected] = useState(0);

  const boxes = () =>
    Array.from(
      form.current?.querySelectorAll<HTMLInputElement>('input[name="ids"]') ??
        [],
    );
  const count = () => setSelected(boxes().filter((b) => b.checked).length);
  const select = (pick: (box: HTMLInputElement) => boolean) => {
    for (const box of boxes()) box.checked = pick(box);
    count();
  };

  return (
    <form
      ref={form}
      action={formAction}
      onChange={count}
      className="flex flex-1 flex-col"
    >
      <input type="hidden" name="returnTo" value={returnTo} />
      <div className="flex-1">{children}</div>
      <div className="sticky bottom-0 z-10 flex flex-col gap-2 border-t border-border bg-background/95 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur">
        {state.error && !pending ? (
          <p
            role="alert"
            className="text-xs font-semibold text-red-700 dark:text-red-300"
          >
            {state.error}
          </p>
        ) : null}
        {pending ? (
          <p role="status" className="text-xs text-muted">
            Moving {selected} email{selected === 1 ? "" : "s"} to trash…
          </p>
        ) : state.message ? (
          <p role="status" className="text-xs text-muted">
            {state.message}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={pending || selected === 0}
            className={`${BUTTON} bg-foreground text-background`}
          >
            🗑 Trash selected ({selected})
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => select((b) => b.dataset.category === "marketing")}
            className={`${BUTTON} border border-border bg-surface`}
          >
            Select all marketing
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => select(() => false)}
            className={`${BUTTON} border border-border bg-surface`}
          >
            Select none
          </button>
        </div>
      </div>
    </form>
  );
}
