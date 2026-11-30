import type { DatabaseSync } from "node:sqlite";

/** The user's notes about a sender ("my accountant, we use Du"); trusted input for the agent. */
export function readSenderNote(
  database: DatabaseSync,
  userId: string,
  senderAddress: string,
): string | null {
  const row = database
    .prepare(
      "SELECT note FROM sender_notes WHERE user_id = ? AND sender_address = ?",
    )
    .get(userId, senderAddress.toLowerCase()) as { note: string } | undefined;
  return row?.note ?? null;
}

/** Empty note = delete. */
export function writeSenderNote(
  database: DatabaseSync,
  userId: string,
  senderAddress: string,
  note: string,
  now: number,
): void {
  const address = senderAddress.toLowerCase();
  if (!note.trim()) {
    database
      .prepare(
        "DELETE FROM sender_notes WHERE user_id = ? AND sender_address = ?",
      )
      .run(userId, address);
    return;
  }
  database
    .prepare(
      `INSERT INTO sender_notes (user_id, sender_address, note, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, sender_address)
       DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at`,
    )
    .run(userId, address, note.trim(), now);
}
