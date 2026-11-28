import type { DatabaseSync } from "node:sqlite";
import { CATEGORIES, type Category } from "@/lib/categorization/prompt";

export type Categorization = {
  category: Category;
  confidence: number;
  reason: string;
  unsubscribe: string | null;
  model: string;
  createdAt: number;
  /** When the user chose to process spam/marketing as a regular email. */
  keptAt: number | null;
};

type Row = {
  category: string;
  confidence: number;
  reason: string;
  unsubscribe: string | null;
  model: string;
  created_at: number;
  kept_at: number | null;
};

function isCategory(value: string): value is Category {
  return (CATEGORIES as readonly string[]).includes(value);
}

export function readCategorization(
  database: DatabaseSync,
  userId: string,
  messageId: string,
): Categorization | null {
  const row = database
    .prepare(
      `SELECT category, confidence, reason, unsubscribe, model, created_at, kept_at
       FROM message_categorizations WHERE user_id = ? AND message_id = ?`,
    )
    .get(userId, messageId) as Row | undefined;
  // Unknown category = written by an older/newer schema of the prompt: treat as a miss.
  if (!row || !isCategory(row.category)) return null;
  return {
    category: row.category,
    confidence: row.confidence,
    reason: row.reason,
    unsubscribe: row.unsubscribe,
    model: row.model,
    createdAt: row.created_at,
    keptAt: row.kept_at,
  };
}

export function writeCategorization(
  database: DatabaseSync,
  userId: string,
  messageId: string,
  value: Categorization,
): void {
  database
    .prepare(
      `INSERT OR REPLACE INTO message_categorizations
       (user_id, message_id, category, confidence, reason, unsubscribe, model, created_at, kept_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      userId,
      messageId,
      value.category,
      value.confidence,
      value.reason,
      value.unsubscribe,
      value.model,
      value.createdAt,
      value.keptAt,
    );
}

/** Records (or with `null` undoes) "process as regular email". */
export function setKept(
  database: DatabaseSync,
  userId: string,
  messageId: string,
  keptAt: number | null,
): void {
  database
    .prepare(
      "UPDATE message_categorizations SET kept_at = ? WHERE user_id = ? AND message_id = ?",
    )
    .run(keptAt, userId, messageId);
}

/** Moved messages get a new Graph id, so their row would never be read again. */
export function deleteCategorization(
  database: DatabaseSync,
  userId: string,
  messageId: string,
): void {
  database
    .prepare(
      "DELETE FROM message_categorizations WHERE user_id = ? AND message_id = ?",
    )
    .run(userId, messageId);
}
