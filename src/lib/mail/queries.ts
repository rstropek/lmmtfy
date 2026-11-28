/**
 * Pure builders for Graph mail queries. Navigation is keyset-based on
 * receivedDateTime (not $skip), so it stays stable while messages are moved
 * out of / arrive in the inbox.
 */

export const INBOX = "/me/mailFolders/inbox";

export type Direction = "older" | "newer";

/** OData query, applied with the Graph client's fluent API (`src/lib/graph/client.ts`). */
export type GraphQuery = {
  path: string;
  select?: readonly string[];
  filter?: string;
  orderby?: string;
  top?: number;
  count?: boolean;
};

export function messagePath(id: string): string {
  return `/me/messages/${encodeURIComponent(id)}`;
}

export function newestMessageQuery(): GraphQuery {
  return {
    path: `${INBOX}/messages`,
    select: ["id"],
    orderby: "receivedDateTime desc",
    top: 1,
  };
}

/**
 * Graph returns receivedDateTime truncated to whole seconds but filters on the
 * full stored precision, so `gt <own receivedDateTime>` can match the message
 * itself. Navigation therefore works on whole seconds: the inbox order is
 * (second desc, id desc), and messages sharing a second are ordered by id.
 */
export type MessageKey = { id: string; receivedDateTime: string };

/** Enough to cover every message within one second plus the next neighbor. */
export const NEIGHBOR_WINDOW = 25;

function secondStart(receivedDateTime: string): number {
  return Math.floor(Date.parse(receivedDateTime) / 1000) * 1000;
}

function isoSecond(ms: number): string {
  return new Date(ms).toISOString().replace(".000Z", "Z");
}

/** Candidates for the neighbor in `direction`; pick with `pickNeighbor`. */
export function neighborQuery(
  direction: Direction,
  receivedDateTime: string,
): GraphQuery {
  const start = secondStart(receivedDateTime);
  const older = direction === "older";
  return {
    path: `${INBOX}/messages`,
    // Graph requires $orderby properties to appear first in $filter.
    filter: older
      ? `receivedDateTime lt ${isoSecond(start + 1000)}`
      : `receivedDateTime ge ${isoSecond(start)}`,
    orderby: `receivedDateTime ${older ? "desc" : "asc"}`,
    select: ["id", "receivedDateTime"],
    top: NEIGHBOR_WINDOW,
  };
}

/** Negative if `a` comes before (is newer than) `b` in inbox order. */
export function compareNewestFirst(a: MessageKey, b: MessageKey): number {
  const bySecond =
    secondStart(b.receivedDateTime) - secondStart(a.receivedDateTime);
  if (bySecond !== 0) return bySecond;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

export function pickNeighbor(
  direction: Direction,
  current: MessageKey,
  candidates: readonly MessageKey[],
): string | null {
  return pickNeighbors(direction, current, candidates, 1)[0] ?? null;
}

/** The `count` closest messages in `direction`, closest first. */
export function pickNeighbors(
  direction: Direction,
  current: MessageKey,
  candidates: readonly MessageKey[],
  count: number,
): string[] {
  const sign = direction === "older" ? 1 : -1;
  const ids = new Set<string>();
  return candidates
    .filter((c) => sign * compareNewestFirst(c, current) > 0)
    .sort((a, b) => sign * compareNewestFirst(a, b))
    .filter((c) => !ids.has(c.id) && ids.add(c.id))
    .slice(0, count)
    .map((c) => c.id);
}

/** Number of inbox messages received in a later second than `receivedDateTime`. */
export function newerCountQuery(receivedDateTime: string): GraphQuery {
  return {
    path: `${INBOX}/messages`,
    filter: `receivedDateTime ge ${isoSecond(secondStart(receivedDateTime) + 1000)}`,
    count: true,
    select: ["id"],
    top: 1,
  };
}

/** Messages in the same second that sort before `current` (from newer-direction candidates). */
export function sameSecondNewerCount(
  current: MessageKey,
  candidates: readonly MessageKey[],
): number {
  const start = secondStart(current.receivedDateTime);
  return candidates.filter(
    (c) =>
      secondStart(c.receivedDateTime) === start &&
      compareNewestFirst(c, current) < 0,
  ).length;
}

export const MESSAGE_FIELDS = [
  "id",
  "subject",
  "from",
  "toRecipients",
  "ccRecipients",
  "receivedDateTime",
  "isRead",
  "hasAttachments",
  "importance",
  "body",
  "webLink",
  "conversationId",
] as const;

export function messageQuery(id: string): GraphQuery {
  return { path: messagePath(id), select: MESSAGE_FIELDS };
}

export function inboxStatsQuery(): GraphQuery {
  return { path: INBOX, select: ["totalItemCount", "unreadItemCount"] };
}

/** Internet headers are only returned when selected explicitly. */
export function messageHeadersQuery(id: string): GraphQuery {
  return { path: messagePath(id), select: ["internetMessageHeaders"] };
}

/** Just enough to triage a message: navigation key and sender. */
export function messageSummaryQuery(id: string): GraphQuery {
  return {
    path: messagePath(id),
    select: ["id", "subject", "from", "receivedDateTime"],
  };
}

/** Top-level mail folders (Done folder picker). */
/** Top-level mail folders, or the child folders of `parentId`. */
export function mailFoldersQuery(parentId?: string): GraphQuery {
  return {
    path: parentId
      ? `/me/mailFolders/${encodeURIComponent(parentId)}/childFolders`
      : "/me/mailFolders",
    select: ["id", "displayName", "childFolderCount"],
    top: 250,
  };
}

/** OData string literal (single quotes doubled). */
export function odataString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** Most emails a sender review lists (newest first). */
export const SENDER_REVIEW_LIMIT = 100;

/** Inbox messages from `address` received since `since`, newest first. */
export function senderMessagesQuery(address: string, since: Date): GraphQuery {
  return {
    path: `${INBOX}/messages`,
    // Graph requires $orderby properties to appear first in $filter.
    filter: `receivedDateTime ge ${isoSecond(secondStart(since.toISOString()))} and from/emailAddress/address eq ${odataString(address)}`,
    orderby: "receivedDateTime desc",
    select: ["id", "subject", "receivedDateTime", "isRead"],
    top: SENDER_REVIEW_LIMIT,
  };
}
