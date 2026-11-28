/**
 * Pure builders for Graph mail queries. Navigation is keyset-based on
 * receivedDateTime (not $skip), so it stays stable while messages are moved
 * out of / arrive in the inbox.
 */

export const INBOX = "/me/mailFolders/inbox";

export type Direction = "older" | "newer";

function qs(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
}

export function newestMessageQuery(): string {
  return `${INBOX}/messages?${qs({
    $select: "id",
    $orderby: "receivedDateTime desc",
    $top: "1",
  })}`;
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
): string {
  const start = secondStart(receivedDateTime);
  const older = direction === "older";
  return `${INBOX}/messages?${qs({
    // Graph requires $orderby properties to appear first in $filter.
    $filter: older
      ? `receivedDateTime lt ${isoSecond(start + 1000)}`
      : `receivedDateTime ge ${isoSecond(start)}`,
    $orderby: `receivedDateTime ${older ? "desc" : "asc"}`,
    $select: "id,receivedDateTime",
    $top: String(NEIGHBOR_WINDOW),
  })}`;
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
  const sign = direction === "older" ? 1 : -1;
  let best: MessageKey | null = null;
  for (const c of candidates) {
    if (sign * compareNewestFirst(c, current) <= 0) continue;
    if (!best || sign * compareNewestFirst(c, best) < 0) best = c;
  }
  return best?.id ?? null;
}

/** Number of inbox messages received in a later second than `receivedDateTime`. */
export function newerCountQuery(receivedDateTime: string): string {
  return `${INBOX}/messages?${qs({
    $filter: `receivedDateTime ge ${isoSecond(secondStart(receivedDateTime) + 1000)}`,
    $count: "true",
    $select: "id",
    $top: "1",
  })}`;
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

export function messageQuery(id: string): string {
  return `/me/messages/${encodeURIComponent(id)}?${qs({ $select: MESSAGE_FIELDS.join(",") })}`;
}

export function inboxStatsQuery(): string {
  return `${INBOX}?${qs({ $select: "totalItemCount,unreadItemCount" })}`;
}
