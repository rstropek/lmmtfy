import "server-only";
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

export async function markAsRead(userId: string, id: string): Promise<void> {
  await withGraph(userId, (client) =>
    client.api(messagePath(id)).patch({ isRead: true }),
  );
}

/**
 * Moves a message; `destinationId` is a folder id or a well-known name such as
 * "deleteditems". Returns the new message id (ids change on move).
 */
export async function moveMessage(
  userId: string,
  id: string,
  destinationId: string,
): Promise<string> {
  const moved: { id: string } = await withGraph(userId, (client) =>
    client.api(`${messagePath(id)}/move`).post({ destinationId }),
  );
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
