import path from 'node:path';

function readSecret(name: string, devFallback: string): string {
  const value = process.env[name];
  if (value && value.trim().length >= 8) return value.trim();
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      `Переменная ${name} не задана. Сгенерируйте значение: openssl rand -hex 32`,
    );
  }
  return devFallback;
}

const dataDir = path.resolve(process.env.DATA_DIR ?? './data');

export const env = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '0.0.0.0',
  databaseUrl:
    process.env.DATABASE_URL ?? 'postgres://vault:vault@localhost:5432/vault',
  dataDir,
  reposDir: path.join(dataDir, 'repos'),
  sessionSecret: readSecret('SESSION_SECRET', 'dev-session-secret-change-me'),
  encryptionKey: readSecret('ENCRYPTION_KEY', 'dev-encryption-key-change-me'),
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  allowedOrigins: (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  isProduction: process.env.NODE_ENV === 'production',
  gitBinary: process.env.GIT_BINARY ?? 'git',
  sessionTtlDays: Number(process.env.SESSION_TTL_DAYS ?? 30),
  maxRepoSizeMb: Number(process.env.MAX_REPO_SIZE_MB ?? 4096),
  backupMaxUploadMb: Number(process.env.BACKUP_MAX_UPLOAD_MB ?? 4096),
  vaultLockTimeoutMs: Number(process.env.VAULT_LOCK_TIMEOUT_MS ?? 15_000),
  gitPushTimeoutMs: Number(process.env.GIT_PUSH_TIMEOUT_MS ?? 60_000),
  version: process.env.APP_VERSION ?? '0.7.0-beta.1',
  gitSha: process.env.GIT_SHA ?? 'dev',
};
