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

export function MessageView({
  message,
  nav,
}: {
  message: Message;
  nav: MessageNavProps;
}) {
  const to = formatRecipients(message.toRecipients);
  const cc = formatRecipients(message.ccRecipients);
  return (
    <>
      <article className="flex flex-1 flex-col">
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
        <iframe
          title="Email body"
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          srcDoc={buildEmailDocument(message.body)}
          className="min-h-[60vh] w-full flex-1 bg-white"
        />
      </article>
      <MessageNav {...nav} />
    </>
  );
}
