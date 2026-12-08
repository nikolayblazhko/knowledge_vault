// Environment must be configured before any application module is imported:
// env.ts, db.ts and git.ts read process.env at module load time.
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.RUN_JOBS = 'false';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://vault@127.0.0.1:55432/vault_test';
process.env.DATA_DIR = path.resolve(process.cwd(), '.tmp-api-test');
process.env.SESSION_SECRET = process.env.SESSION_SECRET ?? 'test-session-secret';
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY ?? 'test-encryption-key';
