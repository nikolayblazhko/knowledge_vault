import { pool } from './db.js';
import { env } from './env.js';
import { HttpError } from './http.js';

const TRY_LOCK = 'select pg_try_advisory_lock(hashtextextended($1, 0)) as locked';
const UNLOCK = 'select pg_advisory_unlock(hashtextextended($1, 0))';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Session-level Postgres advisory lock. Works across API replicas sharing the
 * same database and is released automatically if the process dies.
 */
export async function withVaultLock<T>(
  vaultId: string,
  fn: () => Promise<T>,
  timeoutMs = env.vaultLockTimeoutMs,
): Promise<T> {
  const client = await pool.connect();
  const startedAt = Date.now();
  let locked = false;

  try {
    while (!locked) {
      const result = await client.query<{ locked: boolean }>(TRY_LOCK, [vaultId]);
      locked = Boolean(result.rows[0]?.locked);
      if (!locked) {
        if (Date.now() - startedAt > timeoutMs) {
          throw new HttpError(
            423,
            'Другое сохранение этого vault ещё не завершилось. Попробуйте ещё раз.',
            'vault_locked',
          );
        }
        await sleep(50);
      }
    }

    try {
      return await fn();
    } finally {
      await client.query(UNLOCK, [vaultId]).catch(() => undefined);
    }
  } finally {
    client.release();
  }
}
