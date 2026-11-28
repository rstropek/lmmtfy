import type { DatabaseSync } from "node:sqlite";

export type UnsubscribeEntry = {
  senderAddress: string;
  senderName: string;
  instructions: string | null;
  subject: string | null;
  addedAt: number;
};

type Row = {
  sender_address: string;
  sender_name: string;
  instructions: string | null;
  subject: string | null;
  added_at: number;
};

/** Adds or refreshes a sender (one entry per address, case-insensitive). */
export function addToUnsubscribeList(
  database: DatabaseSync,
  userId: string,
  entry: UnsubscribeEntry,
): void {
  database
    .prepare(
      `INSERT INTO unsubscribe_list (user_id, sender_address, sender_name, instructions, subject, added_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, sender_address) DO UPDATE SET
         sender_name = excluded.sender_name,
         instructions = COALESCE(excluded.instructions, unsubscribe_list.instructions),
         subject = excluded.subject,
         added_at = excluded.added_at`,
    )
    .run(
      userId,
      entry.senderAddress.toLowerCase(),
      entry.senderName,
      entry.instructions,
      entry.subject,
      entry.addedAt,
    );
}

export function listUnsubscribe(
  database: DatabaseSync,
  userId: string,
): UnsubscribeEntry[] {
  const rows = database
    .prepare(
      `SELECT sender_address, sender_name, instructions, subject, added_at
       FROM unsubscribe_list WHERE user_id = ? ORDER BY added_at, sender_address`,
    )
    .all(userId) as Row[];
  return rows.map((r) => ({
    senderAddress: r.sender_address,
    senderName: r.sender_name,
    instructions: r.instructions,
    subject: r.subject,
    addedAt: r.added_at,
  }));
}

export function countUnsubscribe(database: DatabaseSync, userId: string) {
  const row = database
    .prepare("SELECT COUNT(*) AS n FROM unsubscribe_list WHERE user_id = ?")
    .get(userId) as { n: number };
  return row.n;
}

export function isOnUnsubscribeList(
  database: DatabaseSync,
  userId: string,
  senderAddress: string,
): boolean {
  return (
    database
      .prepare(
        "SELECT 1 FROM unsubscribe_list WHERE user_id = ? AND sender_address = ?",
      )
      .get(userId, senderAddress.toLowerCase()) !== undefined
  );
}

/**
 * Clears what the user exported: entries added (or refreshed) after the export
 * was rendered survive, so nothing is lost when another tab added one meanwhile.
 */
export function clearUnsubscribe(
  database: DatabaseSync,
  userId: string,
  exportedAt: number,
): number {
  const result = database
    .prepare("DELETE FROM unsubscribe_list WHERE user_id = ? AND added_at <= ?")
    .run(userId, exportedAt);
  return Number(result.changes);
}
