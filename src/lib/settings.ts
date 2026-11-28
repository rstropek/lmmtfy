import type { DatabaseSync } from "node:sqlite";

/** Per-user settings stored in `user_settings` (key/value). */
export type SettingKey = "doneFolderId";

export function getSetting(
  database: DatabaseSync,
  userId: string,
  key: SettingKey,
): string | null {
  const row = database
    .prepare("SELECT value FROM user_settings WHERE user_id = ? AND key = ?")
    .get(userId, key) as { value: string } | undefined;
  return row?.value ?? null;
}

/** `null` removes the setting. */
export function setSetting(
  database: DatabaseSync,
  userId: string,
  key: SettingKey,
  value: string | null,
): void {
  if (value === null) {
    database
      .prepare("DELETE FROM user_settings WHERE user_id = ? AND key = ?")
      .run(userId, key);
    return;
  }
  database
    .prepare(
      `INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value`,
    )
    .run(userId, key, value);
}
