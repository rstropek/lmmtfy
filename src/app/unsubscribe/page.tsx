import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { CopyButton } from "@/components/copy-button";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { unsubscribeMarkdown } from "@/lib/unsubscribe/markdown";
import { listUnsubscribe } from "@/lib/unsubscribe/store";
import { resetUnsubscribeList } from "./actions";

export default function UnsubscribePage() {
  return (
    <>
      <AppHeader />
      <main className="flex flex-1 flex-col gap-4 p-4">
        <h1 className="text-lg font-semibold">Unsubscribe list</h1>
        <Suspense fallback={<p className="text-muted">Loading…</p>}>
          <UnsubscribeContent />
        </Suspense>
      </main>
    </>
  );
}

async function UnsubscribeContent() {
  const user = await getCurrentUser();
  if (!user) redirect("/?returnTo=/unsubscribe");
  const entries = listUnsubscribe(db(), user.id);
  if (entries.length === 0) {
    return (
      <p className="text-muted">
        No senders yet. Add them from spam, marketing or notification emails
        with “Add sender to unsubscribe list”.
      </p>
    );
  }
  const exportedAt = Date.now();
  const markdown = unsubscribeMarkdown(entries, new Date(exportedAt));
  return (
    <>
      <p className="text-sm text-muted">
        {entries.length} sender{entries.length === 1 ? "" : "s"}. Copy the
        Markdown into an agent that does the unsubscribing, then reset the list.
      </p>
      <textarea
        readOnly
        id="unsubscribe-markdown"
        aria-label="Unsubscribe list as Markdown"
        value={markdown}
        className="min-h-80 w-full rounded-lg border border-border bg-surface p-3 font-mono text-xs"
      />
      <div className="flex flex-wrap gap-2">
        <CopyButton targetId="unsubscribe-markdown" />
        <form action={resetUnsubscribeList}>
          <input type="hidden" name="exportedAt" value={exportedAt} />
          <button
            type="submit"
            className="rounded-lg border border-border px-4 py-2 text-sm font-medium"
          >
            Reset list
          </button>
        </form>
      </div>
      <p className="text-xs text-muted">
        Reset removes the {entries.length} sender
        {entries.length === 1 ? "" : "s"} shown here; senders added later stay.
      </p>
    </>
  );
}
