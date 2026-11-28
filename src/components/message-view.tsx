import type { ReactNode } from "react";
import { EmailFrame } from "@/components/email-frame";
import { LocalTime } from "@/components/local-time";
import { MessageNav, type MessageNavProps } from "@/components/message-nav";
import type { EmailAddress, Message } from "@/lib/graph/mail";
import { buildEmailDocument } from "@/lib/mail/sandbox";

function formatAddress(a: EmailAddress | undefined): string {
  if (!a) return "(unknown sender)";
  return a.name && a.name !== a.address
    ? `${a.name} <${a.address}>`
    : a.address;
}

function formatRecipients(list: { emailAddress: EmailAddress }[]): string {
  return list
    .map((r) => r.emailAddress.name || r.emailAddress.address)
    .join(", ");
}

/**
 * Page frame: `children` is the (categorized) message; `actions` (triage
 * buttons) and the nav stick to the bottom so they stay where the thumb is.
 */
export function MessageView({
  nav,
  actions,
  children,
}: {
  nav: MessageNavProps;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <article className="flex flex-1 flex-col">{children}</article>
      <div className="sticky bottom-0 z-10 border-t border-border bg-background/95 backdrop-blur">
        {actions}
        <MessageNav {...nav} />
      </div>
    </>
  );
}

/** Metadata only (subject, sender, date, recipients); safe to show for any email. */
export function MessageHeader({ message }: { message: Message }) {
  const to = formatRecipients(message.toRecipients);
  const cc = formatRecipients(message.ccRecipients);
  return (
    <div className="space-y-1 border-b border-border bg-surface px-4 py-3">
      <h1 className="text-lg leading-snug font-semibold break-words">
        {!message.isRead ? (
          <span
            className="mr-2 inline-block size-2 rounded-full bg-accent align-middle"
            title="Unread"
          />
        ) : null}
        {message.subject || "(no subject)"}
      </h1>
      <p className="text-sm break-words">
        {formatAddress(message.from?.emailAddress)}
      </p>
      <p className="text-xs text-muted">
        <LocalTime iso={message.receivedDateTime} />
        {message.hasAttachments ? " · 📎 attachments" : ""}
        {message.importance === "high" ? " · ❗ high importance" : ""}
      </p>
      {to ? <p className="truncate text-xs text-muted">To: {to}</p> : null}
      {cc ? <p className="truncate text-xs text-muted">Cc: {cc}</p> : null}
    </div>
  );
}

/** The untrusted body, in a sandboxed iframe. */
export function MessageBody({ message }: { message: Message }) {
  return <EmailFrame srcDoc={buildEmailDocument(message.body)} />;
}
