import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import { env } from './env.js';
import { migrate, pool, query } from './db.js';
import { HttpError } from './http.js';
import { initGit } from './git.js';
import authRoutes from './routes/auth.js';
import workspaceRoutes from './routes/workspaces.js';
import adminRoutes from './routes/admin.js';
import departmentRoutes from './routes/departments.js';
import vaultAccessRoutes from './routes/vaultAccess.js';
import vaultRoutes from './routes/vaults.js';
import noteRoutes from './routes/notes.js';
import searchRoutes from './routes/search.js';
import attachmentRoutes from './routes/attachments.js';
import structureRoutes from './routes/structure.js';
import settingsRoutes from './routes/settings.js';
import linksRoutes from './routes/links.js';
import { startJobRunner, stopJobRunner } from './worker.js';

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? 'info' },
  trustProxy: true,
  bodyLimit: 8 * 1024 * 1024,
});

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

await app.register(cookie, { secret: env.sessionSecret });
await app.register(multipart, {
  limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 10 },
});

app.addHook('onRequest', async (request) => {
  if (SAFE_METHODS.has(request.method)) return;
  const origin = request.headers.origin;
  if (!origin) return;

  let sameHost = false;
  try {
    sameHost = new URL(origin).host === request.headers.host;
  } catch {
    sameHost = false;
  }
  if (!sameHost && !env.allowedOrigins.includes(origin)) {
    throw new HttpError(403, 'Источник запроса не разрешён', 'origin_forbidden');
  }
});

app.get('/api/health', async () => ({
  ok: true,
  service: 'vault-api',
  version: env.version,
}));

app.get('/api/version', async () => ({
  version: env.version,
  commit: env.gitSha,
  node: process.version,
}));

// Error/404 handlers must be registered before plugin routes: Fastify captures
// them into child contexts at registration time.
app.setNotFoundHandler((request, reply) => {
  reply.status(404).send({ error: 'Не найдено', code: 'not_found' });
});

app.setErrorHandler((error, request, reply) => {
  if (error instanceof HttpError) {
    return reply.status(error.status).send({
      error: error.message,
      code: error.code,
      details: error.details,
    });
  }

  const fastifyError = error as { statusCode?: number; validation?: unknown; message?: string };
  if (fastifyError.validation) {
    return reply.status(400).send({
      error: 'Проверьте заполнение полей',
      code: 'validation_error',
      details: fastifyError.validation,
    });
  }
  if (fastifyError.statusCode && fastifyError.statusCode >= 400 && fastifyError.statusCode < 500) {
    return reply.status(fastifyError.statusCode).send({
      error: fastifyError.message ?? 'Некорректный запрос',
      code: 'bad_request',
    });
  }

  request.log.error({ err: error }, 'unhandled request error');
  return reply.status(500).send({
    error: 'Внутренняя ошибка сервера',
    code: 'internal_error',
  });
});

await app.register(authRoutes, { prefix: '/api' });
await app.register(workspaceRoutes, { prefix: '/api' });
await app.register(adminRoutes, { prefix: '/api' });
await app.register(departmentRoutes, { prefix: '/api' });
await app.register(vaultAccessRoutes, { prefix: '/api' });
await app.register(vaultRoutes, { prefix: '/api' });
await app.register(noteRoutes, { prefix: '/api' });
await app.register(searchRoutes, { prefix: '/api' });
await app.register(attachmentRoutes, { prefix: '/api' });
await app.register(structureRoutes, { prefix: '/api' });
await app.register(settingsRoutes, { prefix: '/api' });
await app.register(linksRoutes, { prefix: '/api' });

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

app.addHook('onClose', async () => {
  stopJobRunner();
});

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
