import "server-only";
import type { GraphEvent } from "@/lib/graph/calendar";
import { graphGet, request, withGraph } from "@/lib/graph/client";
import {
  inboxStatsQuery,
  type MessageKey,
  mailFoldersQuery,
  messageHeadersQuery,
  messagePath,
  messageQuery,
  messageSummaryQuery,
  neighborQuery,
  newerCountQuery,
  newestMessageQuery,
  pickNeighbor,
  pickNeighbors,
  sameSecondNewerCount,
  senderMessagesQuery,
} from "@/lib/mail/queries";

export type EmailAddress = { name: string; address: string };
type Recipient = { emailAddress: EmailAddress };

export type Message = {
  "@odata.type"?: string;
  id: string;
  subject: string | null;
  from?: Recipient;
  toRecipients: Recipient[];
  ccRecipients: Recipient[];
  receivedDateTime: string;
  isRead: boolean;
  hasAttachments: boolean;
  importance: "low" | "normal" | "high";
  body: { contentType: "html" | "text"; content: string };
  webLink: string;
  conversationId: string;
};

type Collection<T> = { value: T[]; "@odata.count"?: number };

export async function getNewestMessageId(
  userId: string,
): Promise<string | null> {
  const result = await graphGet<Collection<{ id: string }>>(
    userId,
    newestMessageQuery(),
  );
  return result.value[0]?.id ?? null;
}

export async function getMessage(userId: string, id: string): Promise<Message> {
  return graphGet<Message>(userId, messageQuery(id));
}

export function isMeetingRequest(message: Pick<Message, "@odata.type">) {
  return message["@odata.type"] === "#microsoft.graph.eventMessageRequest";
}

export type MeetingEvent = GraphEvent & {
  changeKey: string;
  type: "singleInstance" | "occurrence" | "exception" | "seriesMaster";
  originalStartTimeZone?: string;
  responseRequested?: boolean;
};

export type MeetingRequest = Pick<Message, "@odata.type"> & {
  receivedDateTime: string;
  sentDateTime: string;
  isOutOfDate?: boolean;
  event?: MeetingEvent | null;
};

export async function getMeetingRequest(
  userId: string,
  messageId: string,
): Promise<MeetingRequest> {
  return withGraph(userId, (client) =>
    client
      .api(messagePath(messageId))
      .expand("microsoft.graph.eventMessage/event")
      .header("Prefer", 'outlook.timezone="UTC"')
      .get(),
  );
}

export type MessageSummary = Pick<
  Message,
  "id" | "subject" | "from" | "receivedDateTime"
>;

export async function getMessageSummary(
  userId: string,
  id: string,
): Promise<MessageSummary> {
  return graphGet<MessageSummary>(userId, messageSummaryQuery(id));
}

const IMMUTABLE_ID = 'IdType="ImmutableId"';

/** Use this ID when Outlook may move the message between operations. */
export async function getImmutableMessageId(
  userId: string,
  id: string,
): Promise<string> {
  const message: { id: string } = await withGraph(userId, (client) =>
    client
      .api(messagePath(id))
      .select("id")
      .header("Prefer", IMMUTABLE_ID)
      .get(),
  );
  return message.id;
}

export async function markAsRead(
  userId: string,
  id: string,
  immutable = false,
): Promise<{ parentFolderId?: string }> {
  return withGraph(userId, (client) => {
    const item = client.api(messagePath(id));
    if (immutable) item.header("Prefer", IMMUTABLE_ID);
    return item.patch({ isRead: true });
  });
}

/**
 * Moves a message; `destinationId` is a folder id or a well-known name such as
 * "deleteditems". Returns the new message id (ids change on move).
 */
export async function moveMessage(
  userId: string,
  id: string,
  destinationId: string,
  immutable = false,
): Promise<string> {
  const moved: { id: string } = await withGraph(userId, (client) => {
    const item = client.api(`${messagePath(id)}/move`);
    if (immutable) item.header("Prefer", IMMUTABLE_ID);
    return item.post({ destinationId });
  });
  return moved.id;
}

export type MailFolder = {
  id: string;
  displayName: string;
  /** Display names from the top-level folder down, e.g. ["Inbox", "Erledigt"]. */
  path: string[];
};

type GraphMailFolder = {
  id: string;
  displayName: string;
  childFolderCount?: number;
};

/**
 * All mail folders including nested ones (e.g. a "Done" folder below the
 * inbox), depth-first with siblings sorted by name.
 */
export async function listMailFolders(userId: string): Promise<MailFolder[]> {
  const walk = async (parent: MailFolder | null): Promise<MailFolder[]> => {
    const { value } = await graphGet<Collection<GraphMailFolder>>(
      userId,
      mailFoldersQuery(parent?.id),
    );
    value.sort((a, b) => a.displayName.localeCompare(b.displayName));
    const levels = await Promise.all(
      value.map(async (f) => {
        const folder: MailFolder = {
          id: f.id,
          displayName: f.displayName,
          path: [...(parent?.path ?? []), f.displayName],
        };
        return [
          folder,
          ...((f.childFolderCount ?? 0) > 0 ? await walk(folder) : []),
        ];
      }),
    );
    return levels.flat();
  };
  return walk(null);
}

export type InternetHeader = { name: string; value: string };

export async function getMessageHeaders(
  userId: string,
  id: string,
): Promise<InternetHeader[]> {
  const result = await graphGet<{ internetMessageHeaders?: InternetHeader[] }>(
    userId,
    messageHeadersQuery(id),
  );
  return result.internetMessageHeaders ?? [];
}

/** How many upcoming (older) messages get categorized in the background. */
export const UPCOMING_COUNT = 3;

export type Navigation = {
  olderId: string | null;
  /** The next few messages to process (olderId first), for background work. */
  upcomingIds: string[];
  newerId: string | null;
  /** Zero-based position in the inbox (newest = 0), or null if unknown. */
  position: number | null;
};

export async function getNavigation(
  userId: string,
  current: MessageKey,
): Promise<Navigation> {
  const candidates = (direction: "older" | "newer") =>
    graphGet<Collection<MessageKey>>(
      userId,
      neighborQuery(direction, current.receivedDateTime),
    ).then((r) => r.value);
  const [older, newer, newerCount] = await Promise.all([
    candidates("older"),
    candidates("newer"),
    withGraph<Collection<{ id: string }>>(userId, (client) =>
      request(client, newerCountQuery(current.receivedDateTime))
        .header("ConsistencyLevel", "eventual")
        .get(),
    )
      .then((r) => r["@odata.count"] ?? null)
      .catch(() => null),
  ]);
  return {
    olderId: pickNeighbor("older", current, older),
    upcomingIds: pickNeighbors("older", current, older, UPCOMING_COUNT),
    newerId: pickNeighbor("newer", current, newer),
    position:
      newerCount === null
        ? null
        : newerCount + sameSecondNewerCount(current, newer),
  };
}

export async function getInboxStats(
  userId: string,
): Promise<{ totalItemCount: number; unreadItemCount: number }> {
  return graphGet(userId, inboxStatsQuery());
}

export type SenderMessage = Pick<
  Message,
  "id" | "subject" | "receivedDateTime" | "isRead"
>;

/** Inbox messages from `address` since `since`, newest first (capped). */
export async function listSenderMessages(
  userId: string,
  address: string,
  since: Date,
): Promise<SenderMessage[]> {
  const result = await graphGet<Collection<SenderMessage>>(
    userId,
    senderMessagesQuery(address, since),
  );
  return result.value;
}

export type TextMessage = Pick<
  Message,
  | "id"
  | "subject"
  | "from"
  | "toRecipients"
  | "ccRecipients"
  | "receivedDateTime"
  | "conversationId"
> & { body: { contentType: "text"; content: string } };

const TEXT_MESSAGE_FIELDS = [
  "id",
  "subject",
  "from",
  "toRecipients",
  "ccRecipients",
  "receivedDateTime",
  "conversationId",
  "body",
];
const TEXT_BODY = 'outlook.body-content-type="text"';

/** KQL search term for `$search`; quotes are not allowed inside. */
function searchTerm(kql: string): string {
  return `"${kql.replaceAll('"', "")}"`;
}

/**
 * Messages with plain-text bodies, newest first. `search` is KQL over all
 * folders (or `folder`), e.g. `participants:a@b.com subject:invoice`; it uses
 * the search index, so very new messages may be missing. `conversationId`
 * lists one thread instead (no search, all folders).
 */
export async function searchMessages(
  userId: string,
  query:
    | { search: string; folder?: "sentitems"; top: number }
    | { conversationId: string; top: number },
): Promise<TextMessage[]> {
  const result: Collection<TextMessage> = await withGraph(userId, (client) => {
    if ("conversationId" in query) {
      return client
        .api("/me/messages")
        .filter(
          `conversationId eq '${query.conversationId.replaceAll("'", "''")}'`,
        )
        .select(TEXT_MESSAGE_FIELDS)
        .top(query.top)
        .header("Prefer", TEXT_BODY)
        .get();
    }
    return client
      .api(
        query.folder
          ? `/me/mailFolders/${query.folder}/messages`
          : "/me/messages",
      )
      .search(searchTerm(query.search))
      .select(TEXT_MESSAGE_FIELDS)
      .top(query.top)
      .header("Prefer", TEXT_BODY)
      .get();
  });
  // $search can't be combined with $orderby, and $filter by conversation can't
  // either (InefficientFilter), so sort here.
  return result.value.sort((a, b) =>
    b.receivedDateTime.localeCompare(a.receivedDateTime),
  );
}

export async function getTextMessage(
  userId: string,
  id: string,
): Promise<TextMessage> {
  return withGraph(userId, (client) =>
    client
      .api(messagePath(id))
      .select(TEXT_MESSAGE_FIELDS)
      .header("Prefer", TEXT_BODY)
      .get(),
  );
}

export type AttachmentInfo = {
  name: string;
  contentType: string;
  size: number;
};

export async function listAttachments(
  userId: string,
  id: string,
): Promise<AttachmentInfo[]> {
  const result: Collection<AttachmentInfo & { isInline?: boolean }> =
    await withGraph(userId, (client) =>
      client
        .api(`${messagePath(id)}/attachments`)
        .select(["name", "contentType", "size", "isInline"])
        .get(),
    );
  return result.value
    .filter((a) => !a.isInline)
    .map(({ name, contentType, size }) => ({ name, contentType, size }));
}

const recipients = (addresses: readonly string[]) =>
  addresses.map((address) => ({ emailAddress: { address } }));

/**
 * Replies (to sender or all) or forwards with `comment` above the quoted
 * original. `draft` saves it to Drafts instead of sending.
 */
export async function respondToMessage(
  userId: string,
  id: string,
  response: {
    kind: "reply" | "replyAll" | "forward";
    commentHtml: string;
    to?: readonly string[];
    cc?: readonly string[];
    draft: boolean;
  },
): Promise<void> {
  const verb = {
    reply: response.draft ? "createReply" : "reply",
    replyAll: response.draft ? "createReplyAll" : "replyAll",
    forward: response.draft ? "createForward" : "forward",
  }[response.kind];
  const body: Record<string, unknown> = { comment: response.commentHtml };
  if (response.kind === "forward") {
    body.message = {
      toRecipients: recipients(response.to ?? []),
      ccRecipients: recipients(response.cc ?? []),
    };
  }
  await withGraph(userId, (client) =>
    client.api(`${messagePath(id)}/${verb}`).post(body),
  );
}

/** A new email; `draft` saves it to Drafts instead of sending. */
export async function sendNewMessage(
  userId: string,
  message: {
    to: readonly string[];
    cc: readonly string[];
    subject: string;
    html: string;
    draft: boolean;
  },
): Promise<void> {
  const graphMessage = {
    subject: message.subject,
    body: { contentType: "html", content: message.html },
    toRecipients: recipients(message.to),
    ccRecipients: recipients(message.cc),
  };
  await withGraph(userId, (client) =>
    message.draft
      ? client.api("/me/messages").post(graphMessage)
      : client.api("/me/sendMail").post({ message: graphMessage }),
  );
}
