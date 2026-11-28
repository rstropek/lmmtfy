import "server-only";
import { graphGet } from "@/lib/graph/client";
import {
  inboxStatsQuery,
  type MessageKey,
  messageQuery,
  neighborQuery,
  newerCountQuery,
  newestMessageQuery,
  pickNeighbor,
  sameSecondNewerCount,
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

export type Navigation = {
  olderId: string | null;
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
    graphGet<Collection<{ id: string }>>(
      userId,
      newerCountQuery(current.receivedDateTime),
      { ConsistencyLevel: "eventual" },
    )
      .then((r) => r["@odata.count"] ?? null)
      .catch(() => null),
  ]);
  return {
    olderId: pickNeighbor("older", current, older),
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
