"use client";

import { useActionState } from "react";
import type { RsvpState } from "@/app/mail/[id]/invite-actions";
import { INVITE_RESPONSES } from "@/lib/triage/invite";

export function RsvpForm({
  action,
  current,
  series,
  sendResponse,
}: {
  action: (state: RsvpState, formData: FormData) => Promise<RsvpState>;
  current: string | null;
  series: boolean;
  sendResponse: boolean;
}) {
  const [state, submit, pending] = useActionState(action, {});
  if (state.result)
    return (
      <div className="space-y-1">
        <p role="status" className="text-sm font-medium">
          {state.result}
        </p>
        {state.error ? (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {state.error}
          </p>
        ) : null}
      </div>
    );
  return (
    <form action={submit} className="space-y-2">
      <fieldset disabled={pending} className="flex flex-wrap gap-2">
        <legend className="mb-1.5 text-sm font-medium">
          {series ? "RSVP for the series" : "RSVP"}
        </legend>
        {Object.entries(INVITE_RESPONSES).map(([value, decision]) => (
          <button
            key={value}
            type="submit"
            name="response"
            value={value}
            disabled={decision.status === current}
            className="min-h-10 rounded-md border border-border bg-background px-3 text-sm font-medium hover:border-accent disabled:opacity-50"
          >
            {decision.label}
          </button>
        ))}
      </fieldset>
      <p className="text-xs text-muted">
        {sendResponse
          ? "Your choice sends a response to the organizer."
          : "Your choice updates your Outlook calendar."}
        {" The invite is then marked as read and moved to Done."}
      </p>
      {pending ? (
        <p role="status" className="text-sm text-muted">
          Saving RSVP…
        </p>
      ) : null}
      {state.error ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
