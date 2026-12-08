import './env.js';
import fs from 'node:fs/promises';

export default async function globalSetup(): Promise<void> {
  const dataDir = process.env.DATA_DIR!;

  const { pool, migrate } = await import('../src/db.js');

  // A fresh schema guarantees the first registered user becomes the system
  // administrator, which some tests rely on.
  await pool.query('drop schema if exists public cascade');
  await pool.query('create schema public');

  // Vault repositories are keyed by random ids, so stale directories from a
  // previous run would only waste disk space.
  await fs.rm(dataDir, { recursive: true, force: true });

  await migrate();

  const { initGit } = await import('../src/git.js');
  await initGit();

  await pool.end();
}
