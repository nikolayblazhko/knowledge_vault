import { one, query } from './db.js';

export type SystemSettingRow = {
  value: unknown;
  updatedAt: string | null;
  updatedBy: string | null;
};

export async function readSystemSetting(key: string): Promise<SystemSettingRow | null> {
  return one<SystemSettingRow>(
    `select value, updated_at as "updatedAt", updated_by as "updatedBy"
       from system_settings
      where key = $1`,
    [key],
  );
}

export async function writeSystemSetting(
  key: string,
  value: unknown,
  updatedBy: string | null,
): Promise<SystemSettingRow> {
  const row = await one<SystemSettingRow>(
    `insert into system_settings (key, value, updated_at, updated_by)
     values ($1, $2::jsonb, now(), $3)
     on conflict (key) do update
        set value = excluded.value,
            updated_at = now(),
            updated_by = excluded.updated_by
     returning value, updated_at as "updatedAt", updated_by as "updatedBy"`,
    [key, JSON.stringify(value), updatedBy],
  );
  if (!row) throw new Error(`Failed to save system setting ${key}`);
  return row;
}

export async function deleteSystemSetting(key: string): Promise<void> {
  await query('delete from system_settings where key = $1', [key]);
}
