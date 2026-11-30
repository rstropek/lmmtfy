import type { DatabaseSync } from "node:sqlite";
import type { ProposalValue, RunStatus, Timeline } from "@/lib/agent/events";

export type StoredRun = {
  id: string;
  messageId: string;
  status: RunStatus;
  instruction: string | null;
  timeline: Timeline;
  /** Short reference → Graph id, the allow-list for event operations. */
  refs: Record<string, string>;
  result: ProposalValue | null;
  /** Indexes of operations carried out. */
  executed: number[];
  model: string;
  createdAt: number;
  updatedAt: number;
};

type Row = {
  id: string;
  message_id: string;
  status: RunStatus;
  instruction: string | null;
  timeline: string;
  refs: string;
  result: string | null;
  executed: string;
  model: string;
  created_at: number;
  updated_at: number;
};

function fromRow(row: Row): StoredRun | null {
  try {
    return {
      id: row.id,
      messageId: row.message_id,
      status: row.status,
      instruction: row.instruction,
      timeline: JSON.parse(row.timeline),
      refs: JSON.parse(row.refs),
      result: row.result === null ? null : JSON.parse(row.result),
      executed: JSON.parse(row.executed),
      model: row.model,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  } catch {
    return null; // Corrupt row: start a new run.
  }
}

/** A new run replaces earlier runs of the same message. */
export function insertRun(
  database: DatabaseSync,
  userId: string,
  run: StoredRun,
): void {
  deleteRuns(database, userId, run.messageId);
  database
    .prepare(
      `INSERT INTO agent_runs (id, user_id, message_id, status, instruction,
         timeline, refs, result, executed, model, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      run.id,
      userId,
      run.messageId,
      run.status,
      run.instruction,
      JSON.stringify(run.timeline),
      JSON.stringify(run.refs),
      run.result === null ? null : JSON.stringify(run.result),
      JSON.stringify(run.executed),
      run.model,
      run.createdAt,
      run.updatedAt,
    );
}

/** Progress of a live run; a new proposal resets the executed operations. */
export function updateRun(
  database: DatabaseSync,
  userId: string,
  id: string,
  change: Pick<StoredRun, "status" | "timeline" | "refs" | "result">,
  now: number,
): void {
  database
    .prepare(
      `UPDATE agent_runs SET status = ?, timeline = ?, refs = ?,
         executed = CASE WHEN result IS ? THEN executed ELSE '[]' END,
         result = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    )
    .run(
      change.status,
      JSON.stringify(change.timeline),
      JSON.stringify(change.refs),
      change.result === null ? null : JSON.stringify(change.result),
      change.result === null ? null : JSON.stringify(change.result),
      now,
      id,
      userId,
    );
}

export function readRun(
  database: DatabaseSync,
  userId: string,
  id: string,
): StoredRun | null {
  const row = database
    .prepare("SELECT * FROM agent_runs WHERE id = ? AND user_id = ?")
    .get(id, userId) as Row | undefined;
  return row ? fromRow(row) : null;
}

export function readLatestRun(
  database: DatabaseSync,
  userId: string,
  messageId: string,
): StoredRun | null {
  const row = database
    .prepare(
      `SELECT * FROM agent_runs WHERE user_id = ? AND message_id = ?
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(userId, messageId) as Row | undefined;
  return row ? fromRow(row) : null;
}

export function markExecuted(
  database: DatabaseSync,
  userId: string,
  id: string,
  index: number,
): void {
  const run = readRun(database, userId, id);
  if (!run || run.executed.includes(index)) return;
  database
    .prepare("UPDATE agent_runs SET executed = ? WHERE id = ? AND user_id = ?")
    .run(JSON.stringify([...run.executed, index]), id, userId);
}

/** After the disposition: no email content is kept beyond processing. */
export function deleteRuns(
  database: DatabaseSync,
  userId: string,
  messageId: string,
): void {
  database
    .prepare("DELETE FROM agent_runs WHERE user_id = ? AND message_id = ?")
    .run(userId, messageId);
}
