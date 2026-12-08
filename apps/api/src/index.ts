import { env } from './env.js';
import { migrate, pool, query } from './db.js';
import { initGit } from './git.js';
import { startJobRunner } from './worker.js';
import { buildApp } from './app.js';

const app = await buildApp();

async function start(): Promise<void> {
  await initGit();
  await migrate();
  // Abandoned SSH setup attempts are invisible to users; clean them up.
  await query(
    "delete from vaults where sync_state = 'awaiting_key' and created_at < now() - interval '1 day'",
  ).catch(() => undefined);

  if (process.env.RUN_JOBS !== 'false') {
    startJobRunner();
  }
  await app.listen({ port: env.port, host: env.host });
  app.log.info(`vault api listening on ${env.host}:${env.port}`);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    app
      .close()
      .then(() => pool.end())
      .then(() => process.exit(0))
      .catch(() => process.exit(1));
  });
}

start().catch((error) => {
  app.log.error({ err: error }, 'failed to start');
  process.exit(1);
});
