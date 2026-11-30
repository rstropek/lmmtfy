import type { DatabaseSync } from "node:sqlite";
import type { AnalysisContext, AnalysisResult } from "@/lib/analysis/prompt";

export type StoredAnalysis = {
  context: AnalysisContext;
  result: AnalysisResult;
  /** Indexes of suggestions the user carried out. */
  executed: number[];
  model: string;
  createdAt: number;
};

type Row = {
  context: string;
  result: string;
  executed: string;
  model: string;
  created_at: number;
};

export function readAnalysis(
  database: DatabaseSync,
  userId: string,
  messageId: string,
): StoredAnalysis | null {
  const row = database
    .prepare(
      `SELECT context, result, executed, model, created_at
       FROM message_analyses WHERE user_id = ? AND message_id = ?`,
    )
    .get(userId, messageId) as Row | undefined;
  if (!row) return null;
  try {
    return {
      context: JSON.parse(row.context),
      result: JSON.parse(row.result),
      executed: JSON.parse(row.executed),
      model: row.model,
      createdAt: row.created_at,
    };
  } catch {
    return null; // Corrupt row: analyze again.
  }
}

export function writeAnalysis(
  database: DatabaseSync,
  userId: string,
  messageId: string,
  value: StoredAnalysis,
): void {
  database
    .prepare(
      `INSERT OR REPLACE INTO message_analyses
       (user_id, message_id, context, result, executed, model, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      userId,
      messageId,
      JSON.stringify(value.context),
      JSON.stringify(value.result),
      JSON.stringify(value.executed),
      value.model,
      value.createdAt,
    );
}

export function markExecuted(
  database: DatabaseSync,
  userId: string,
  messageId: string,
  index: number,
): void {
  const current = readAnalysis(database, userId, messageId);
  if (!current || current.executed.includes(index)) return;
  database
    .prepare(
      "UPDATE message_analyses SET executed = ? WHERE user_id = ? AND message_id = ?",
    )
    .run(JSON.stringify([...current.executed, index]), userId, messageId);
}

/** Moved messages get a new Graph id, so their row would never be read again. */
export function deleteAnalysis(
  database: DatabaseSync,
  userId: string,
  messageId: string,
): void {
  database
    .prepare(
      "DELETE FROM message_analyses WHERE user_id = ? AND message_id = ?",
    )
    .run(userId, messageId);
}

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
