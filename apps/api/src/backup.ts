import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createReadStream } from 'node:fs';
import pg from 'pg';
import { pool } from './db.js';
import { env } from './env.js';
import { HttpError } from './http.js';
import { beginMaintenance, endMaintenance, markMaintenanceFatal } from './maintenance.js';
import { waitForWorkerIdle } from './worker.js';

const ARCHIVE_FORMAT = 'vault-backup';
const ARCHIVE_VERSION = 1;
const ARCHIVE_RE = /^vault-\d{8}-\d{6}-\d{3}\.tar\.gz$/;
const MAX_LISTING_BYTES = 64 * 1024 * 1024;

export type BackupReason = 'manual' | 'pre-restore' | 'scheduled';

export type BackupInfo = {
  name: string;
  size: number;
  createdAt: string;
};

type DbTarget = {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  sslmode: string | null;
};

type Manifest = {
  format: string;
  version: number;
  createdAt: string;
  appVersion: string;
  reason: BackupReason;
  database: { file: string; bytes: number; sha256: string };
  data: { file: string; bytes: number; sha256: string };
};

type StagedRestore = {
  databaseFile: string;
  dataFile: string;
  manifest: Manifest;
  repoDir: string;
};

function backupDir(): string {
  return path.join(env.dataDir, 'backups');
}

async function ensureBackupDir(): Promise<void> {
  await fs.mkdir(backupDir(), { recursive: true, mode: 0o700 });
}

function timestamp(date = new Date()): string {
  const pad = (value: number, length = 2) => String(value).padStart(length, '0');
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
  ].join('') + '-' + [
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds()),
  ].join('') + '-' + pad(date.getUTCMilliseconds(), 3);
}

function newBackupName(): string {
  return `vault-${timestamp()}.tar.gz`;
}

export function backupPath(name: string): string {
  if (!ARCHIVE_RE.test(name)) {
    throw new HttpError(400, 'Некорректное имя резервной копии', 'backup_name_invalid');
  }
  return path.join(backupDir(), name);
}

function sidecarPath(archivePath: string): string {
  return `${archivePath}.sha256`;
}

function databaseTarget(): DbTarget {
  let url: URL;
  try {
    url = new URL(env.databaseUrl);
  } catch {
    throw new Error('DATABASE_URL is not a valid URL');
  }

  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!database) throw new Error('DATABASE_URL does not contain a database name');

  return {
    host: url.hostname,
    port: Number(url.port || 5432),
    user: decodeURIComponent(url.username) || 'postgres',
    password: decodeURIComponent(url.password),
    database,
    sslmode: url.searchParams.get('sslmode'),
  };
}

function connectionArgs(target: DbTarget, database = target.database): string[] {
  return [
    '--host', target.host,
    '--port', String(target.port),
    '--username', target.user,
    '--dbname', database,
  ];
}

function toolEnv(target: DbTarget): NodeJS.ProcessEnv {
  const value: NodeJS.ProcessEnv = { PGPASSWORD: target.password };
  if (target.sslmode) value.PGSSLMODE = target.sslmode;
  return value;
}

function adminConnectionString(target: DbTarget, database: string): string {
  const url = new URL('postgres://localhost');
  url.hostname = target.host;
  url.port = String(target.port);
  url.username = target.user;
  url.password = target.password;
  url.pathname = `/${database}`;
  if (target.sslmode) url.searchParams.set('sslmode', target.sslmode);
  return url.toString();
}

type RunOptions = {
  env?: NodeJS.ProcessEnv;
  cwd?: string;
};

function run(command: string, args: string[], options: RunOptions = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      const detail = stderr.trim();
      reject(new Error(`${command} exited with code ${code}${detail ? `: ${detail}` : ''}`));
    });
  });
}

function capture(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let overflow = false;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (overflow) return;
      stdout += chunk;
      if (Buffer.byteLength(stdout) > MAX_LISTING_BYTES) {
        overflow = true;
        child.kill('SIGKILL');
      }
    });
    child.stderr.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (overflow) {
        reject(new Error(`${command} produced too much output`));
        return;
      }
      if (code === 0) {
        resolve(stdout);
        return;
      }
      const detail = stderr.trim();
      reject(new Error(`${command} exited with code ${code}${detail ? `: ${detail}` : ''}`));
    });
  });
}

async function sha256File(file: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  for await (const chunk of createReadStream(file)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

async function writeFileSecure(file: string, content: string): Promise<void> {
  await fs.writeFile(file, content, { mode: 0o600 });
}

async function cleanup(pathToRemove: string): Promise<void> {
  await fs.rm(pathToRemove, { recursive: true, force: true }).catch(() => undefined);
}

export async function listBackups(): Promise<BackupInfo[]> {
  await ensureBackupDir();
  const entries = await fs.readdir(backupDir(), { withFileTypes: true });
  const backups: BackupInfo[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !ARCHIVE_RE.test(entry.name)) continue;
    try {
      const stat = await fs.stat(path.join(backupDir(), entry.name));
      backups.push({
        name: entry.name,
        size: stat.size,
        createdAt: stat.mtime.toISOString(),
      });
    } catch {
      // A backup removed between readdir and stat is simply skipped.
    }
  }
  return backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function deleteBackup(name: string): Promise<void> {
  const archive = backupPath(name);
  try {
    await fs.unlink(archive);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new HttpError(404, 'Резервная копия не найдена', 'backup_not_found');
    }
    throw error;
  }
  await fs.unlink(sidecarPath(archive)).catch(() => undefined);
}

/**
 * Removes archives older than the retention window. The newest `keepLatest`
 * archives are always preserved so retention can never wipe every copy.
 */
export async function pruneBackups(
  retentionDays: number,
  keepLatest = 1,
): Promise<string[]> {
  const days = Math.floor(retentionDays);
  if (!Number.isFinite(days) || days < 1) return [];
  const backups = await listBackups();
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const removed: string[] = [];
  for (const [index, backup] of backups.entries()) {
    if (index < keepLatest) continue;
    if (new Date(backup.createdAt).getTime() >= cutoff) continue;
    await deleteBackup(backup.name)
      .then(() => removed.push(backup.name))
      .catch(() => undefined);
  }
  return removed;
}

/** Free bytes on the file system that holds the data directory. */
export async function freeDiskBytes(): Promise<number | null> {
  try {
    const stats = await fs.statfs(env.dataDir);
    return stats.bavail * stats.bsize;
  } catch {
    return null;
  }
}

/**
 * Writes a self-contained archive with the PostgreSQL dump and all vault
 * repositories. The caller is responsible for maintenance mode.
 */
export async function createBackup(reason: BackupReason): Promise<BackupInfo> {
  await waitForWorkerIdle();
  await ensureBackupDir();
  const tmpRoot = path.join(env.dataDir, 'tmp');
  await fs.mkdir(tmpRoot, { recursive: true, mode: 0o700 });
  const workDir = await fs.mkdtemp(path.join(tmpRoot, 'vault-backup-'));
  const createdAt = new Date().toISOString();
  const name = newBackupName();
  const archive = path.join(backupDir(), name);
  const archiveTmp = path.join(workDir, 'archive.tar.gz');

  try {
    const target = databaseTarget();
    const databaseFile = path.join(workDir, 'db.sql');
    await run(
      'pg_dump',
      [
        ...connectionArgs(target),
        '--no-owner',
        '--no-privileges',
        '--clean',
        '--if-exists',
        '--format=plain',
        '--file', databaseFile,
      ],
      { env: toolEnv(target) },
    );

    const dataFile = path.join(workDir, 'data.tar.gz');
    await run('tar', ['-czf', dataFile, '-C', env.dataDir, 'repos']);

    const [databaseBytes, dataBytes, databaseSha, dataSha] = await Promise.all([
      fs.stat(databaseFile).then((stat) => stat.size),
      fs.stat(dataFile).then((stat) => stat.size),
      sha256File(databaseFile),
      sha256File(dataFile),
    ]);

    const manifest: Manifest = {
      format: ARCHIVE_FORMAT,
      version: ARCHIVE_VERSION,
      createdAt,
      appVersion: env.version,
      reason,
      database: { file: 'db.sql', bytes: databaseBytes, sha256: databaseSha },
      data: { file: 'data.tar.gz', bytes: dataBytes, sha256: dataSha },
    };
    const manifestFile = path.join(workDir, 'manifest.json');
    await writeFileSecure(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);

    await run('tar', [
      '-czf', archiveTmp,
      '-C', workDir,
      'manifest.json', 'db.sql', 'data.tar.gz',
    ]);
    await fs.chmod(archiveTmp, 0o600);
    await fs.rename(archiveTmp, archive);

    const sha = await sha256File(archive);
    await writeFileSecure(sidecarPath(archive), `${sha}  ${name}\n`);

    const stat = await fs.stat(archive);
    return { name, size: stat.size, createdAt };
  } catch (error) {
    await fs.unlink(archive).catch(() => undefined);
    await fs.unlink(sidecarPath(archive)).catch(() => undefined);
    throw error;
  } finally {
    await cleanup(workDir);
  }
}

function invalidArchive(): HttpError {
  return new HttpError(
    400,
    'Файл не является корректной резервной копией Vault',
    'backup_invalid',
  );
}

function safeEntry(raw: string): string {
  const value = raw.startsWith('./') ? raw.slice(2) : raw;
  if (
    !value ||
    value.startsWith('/') ||
    value.includes('\\') ||
    /[\u0000-\u001f]/.test(value)
  ) {
    throw invalidArchive();
  }
  const trimmed = value.endsWith('/') ? value.slice(0, -1) : value;
  if (!trimmed || trimmed.split('/').includes('..')) throw invalidArchive();
  if (path.posix.normalize(trimmed) !== trimmed) throw invalidArchive();
  return trimmed;
}

export function parseTarEntry(line: string): { type: string; name: string } | null {
  const match = line.match(
    /^(\S+)\s+(?:\S+\s+)?\d+\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?\s+(.*)$/,
  );
  if (!match) return null;
  return { type: match[1][0], name: match[2] };
}

async function readManifest(file: string): Promise<Manifest> {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.size > 256 * 1024) throw invalidArchive();

  let parsed: unknown;
  try {
    parsed = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    throw invalidArchive();
  }

  const value = parsed as Partial<Manifest>;
  const database = value.database;
  const data = value.data;
  if (
    value.format !== ARCHIVE_FORMAT ||
    value.version !== ARCHIVE_VERSION ||
    typeof value.createdAt !== 'string' ||
    typeof value.appVersion !== 'string' ||
    (value.reason !== 'manual' &&
      value.reason !== 'pre-restore' &&
      value.reason !== 'scheduled') ||
    !database ||
    database.file !== 'db.sql' ||
    typeof database.bytes !== 'number' ||
    typeof database.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(database.sha256) ||
    !data ||
    data.file !== 'data.tar.gz' ||
    typeof data.bytes !== 'number' ||
    typeof data.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(data.sha256)
  ) {
    throw invalidArchive();
  }
  return value as Manifest;
}

async function verifyFile(file: string, expected: { bytes: number; sha256: string }): Promise<void> {
  let stat;
  try {
    stat = await fs.lstat(file);
  } catch {
    throw invalidArchive();
  }
  if (!stat.isFile() || stat.size !== expected.bytes) throw invalidArchive();
  if ((await sha256File(file)) !== expected.sha256) throw invalidArchive();
}

async function stageArchive(archivePath: string, workDir: string): Promise<StagedRestore> {
  const stageDir = path.join(workDir, 'stage');
  await fs.mkdir(stageDir, { mode: 0o700 });

  let listing: string[];
  try {
    listing = (await capture('tar', ['-tvzf', archivePath]))
      .split('\n')
      .filter((line) => line.length > 0)
      .map((line) => {
        const entry = parseTarEntry(line);
        if (!entry || entry.type !== '-') throw invalidArchive();
        return safeEntry(entry.name);
      });
  } catch {
    throw invalidArchive();
  }

  const allowed = new Set(['manifest.json', 'db.sql', 'data.tar.gz']);
  if (listing.length !== allowed.size || listing.some((entry) => !allowed.has(entry))) {
    throw invalidArchive();
  }

  try {
    await run('tar', ['-xzf', archivePath, '-C', stageDir]);
  } catch {
    throw invalidArchive();
  }

  for (const name of allowed) {
    const stat = await fs.lstat(path.join(stageDir, name)).catch(() => null);
    if (!stat?.isFile()) throw invalidArchive();
  }

  const manifest = await readManifest(path.join(stageDir, 'manifest.json'));
  await verifyFile(path.join(stageDir, 'db.sql'), manifest.database);
  await verifyFile(path.join(stageDir, 'data.tar.gz'), manifest.data);

  let payloadListing: string;
  try {
    payloadListing = await capture('tar', ['-tvzf', path.join(stageDir, 'data.tar.gz')]);
  } catch {
    throw invalidArchive();
  }

  const lines = payloadListing.split('\n').filter((line) => line.length > 0);
  if (lines.length === 0) throw invalidArchive();
  let sawRepos = false;
  for (const line of lines) {
    const entry = parseTarEntry(line);
    if (!entry) throw invalidArchive();
    if (entry.type !== '-' && entry.type !== 'd') throw invalidArchive();
    const name = safeEntry(entry.name);
    if (name === 'repos' || name.startsWith('repos/')) sawRepos = true;
    else throw invalidArchive();
  }
  if (!sawRepos) throw invalidArchive();

  const payloadDir = path.join(workDir, 'payload');
  await fs.mkdir(payloadDir, { mode: 0o700 });
  try {
    await run('tar', ['-xzf', path.join(stageDir, 'data.tar.gz'), '-C', payloadDir]);
  } catch {
    throw invalidArchive();
  }

  const repoDir = path.join(payloadDir, 'repos');
  const repoStat = await fs.lstat(repoDir).catch(() => null);
  if (!repoStat?.isDirectory()) throw invalidArchive();

  return {
    databaseFile: path.join(stageDir, 'db.sql'),
    dataFile: path.join(stageDir, 'data.tar.gz'),
    manifest,
    repoDir,
  };
}

function quoteIdent(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

async function verifyRestoredDatabase(target: DbTarget, database: string): Promise<void> {
  const client = new pg.Client({ connectionString: adminConnectionString(target, database) });
  await client.connect();
  try {
    const required = ['schema_migrations', 'users', 'workspaces', 'vaults'];
    for (const table of required) {
      const result = await client.query<{ present: string | null }>(
        'select to_regclass($1) as present',
        [`public.${table}`],
      );
      if (!result.rows[0]?.present) {
        throw new Error(`restored database has no ${table} table`);
      }
    }

    const users = await client.query<{ count: number }>('select count(*)::int as count from users');
    if ((users.rows[0]?.count ?? 0) === 0) {
      throw new Error('restored database has no users');
    }
    const migrations = await client.query<{ count: number }>(
      'select count(*)::int as count from schema_migrations',
    );
    if ((migrations.rows[0]?.count ?? 0) === 0) {
      throw new Error('restored database has no applied migrations');
    }
  } finally {
    await client.end().catch(() => undefined);
  }
}

export type RestoreResult = {
  manifest: Manifest;
  safetyBackup: BackupInfo;
};

/**
 * Restores an uploaded archive. On success the process is expected to exit so
 * Docker restarts the API against the restored database.
 */
export async function restoreBackup(archivePath: string): Promise<RestoreResult> {
  const tmpRoot = path.join(env.dataDir, 'tmp');
  await fs.mkdir(tmpRoot, { recursive: true, mode: 0o700 });
  const workDir = await fs.mkdtemp(path.join(tmpRoot, 'vault-restore-'));

  let admin: pg.Client | null = null;
  let maintenanceStarted = false;
  let poolClosed = false;
  let tempDatabase = '';
  let oldDatabase = '';
  let swapped = false;
  let oldRepoDir = '';

  try {
    const staged = await stageArchive(archivePath, workDir);
    const target = databaseTarget();
    if (target.database === 'postgres') {
      throw new HttpError(
        400,
        'База данных postgres не поддерживает восстановление из интерфейса',
        'backup_restore_unsupported',
      );
    }

    beginMaintenance('restore');
    maintenanceStarted = true;

    const suffix = crypto.randomBytes(4).toString('hex');
    tempDatabase = `vault_restore_${suffix}`;
    oldDatabase = `vault_previous_${suffix}`;

    admin = new pg.Client({
      connectionString: adminConnectionString(target, 'postgres'),
    });
    await admin.connect();
    await admin.query(`create database ${quoteIdent(tempDatabase)} template template0`);

    try {
      await run(
        'psql',
        [
          ...connectionArgs(target, tempDatabase),
          '--quiet',
          '--set', 'ON_ERROR_STOP=1',
          '--file', staged.databaseFile,
        ],
        { env: toolEnv(target) },
      );
    } catch {
      throw new HttpError(
        400,
        'Не удалось восстановить базу данных из архива',
        'backup_database_invalid',
      );
    }

    try {
      await verifyRestoredDatabase(target, tempDatabase);
    } catch {
      throw new HttpError(
        400,
        'Архив содержит неполную или несовместимую базу данных',
        'backup_database_invalid',
      );
    }

    const safetyBackup = await createBackup('pre-restore');

    // From this point on the pool is unusable, so any failure must restart the
    // API to guarantee a clean state.
    poolClosed = true;
    await pool.end();

    await admin.query(
      `select pg_terminate_backend(pid)
         from pg_stat_activity
        where datname = $1 and pid <> pg_backend_pid()`,
      [target.database],
    );

    await admin.query(
      `alter database ${quoteIdent(target.database)} rename to ${quoteIdent(oldDatabase)}`,
    );
    try {
      await admin.query(
        `alter database ${quoteIdent(tempDatabase)} rename to ${quoteIdent(target.database)}`,
      );
      swapped = true;
    } catch (error) {
      await admin
        .query(`alter database ${quoteIdent(oldDatabase)} rename to ${quoteIdent(target.database)}`)
        .catch(() => undefined);
      throw error;
    }

    oldRepoDir = `${env.reposDir}.old-${suffix}`;
    let movedOld = false;
    try {
      await fs.rename(env.reposDir, oldRepoDir);
      movedOld = true;
      await fs.rename(staged.repoDir, env.reposDir);
    } catch (error) {
      if (movedOld) {
        await fs.rename(oldRepoDir, env.reposDir).catch(() => undefined);
      }
      await admin
        .query(`alter database ${quoteIdent(target.database)} rename to ${quoteIdent(tempDatabase)}`)
        .catch(() => undefined);
      await admin
        .query(`alter database ${quoteIdent(oldDatabase)} rename to ${quoteIdent(target.database)}`)
        .catch(() => undefined);
      throw error;
    }

    // The safety backup is the recovery path if anything below fails.
    await admin
      .query(`drop database if exists ${quoteIdent(oldDatabase)} with (force)`)
      .catch(() => undefined);
    await cleanup(oldRepoDir);

    return { manifest: staged.manifest, safetyBackup };
  } catch (error) {
    if (poolClosed) {
      markMaintenanceFatal();
    } else if (maintenanceStarted) {
      endMaintenance();
    }

    if (admin && tempDatabase && !swapped) {
      await admin
        .query(`drop database if exists ${quoteIdent(tempDatabase)} with (force)`)
        .catch(() => undefined);
    }
    throw error;
  } finally {
    if (admin) await admin.end().catch(() => undefined);
    await cleanup(workDir);
  }
}
