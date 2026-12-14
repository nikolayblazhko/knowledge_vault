import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import { env } from './env.js';
import { HttpError } from './http.js';
import authRoutes from './routes/auth.js';
import workspaceRoutes from './routes/workspaces.js';
import adminRoutes from './routes/admin.js';
import mailRoutes from './routes/mail.js';
import backupRoutes from './routes/backup.js';
import departmentRoutes from './routes/departments.js';
import vaultAccessRoutes from './routes/vaultAccess.js';
import vaultRoutes from './routes/vaults.js';
import noteRoutes from './routes/notes.js';
import searchRoutes from './routes/search.js';
import attachmentRoutes from './routes/attachments.js';
import structureRoutes from './routes/structure.js';
import settingsRoutes from './routes/settings.js';
import avatarRoutes from './routes/avatar.js';
import linksRoutes from './routes/links.js';
import publicBaseRoutes from './routes/publicBases.js';
import { isMaintenanceActive } from './maintenance.js';
import { stopJobRunner } from './worker.js';

export type BuildAppOptions = {
  logger?: FastifyServerOptions['logger'];
};

/**
 * Builds the HTTP app without touching the database, the filesystem or the
 * network. Bootstrapping (migrations, git init, listening) lives in index.ts,
 * so tests can talk to the app through `app.inject()`.
 */
export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? { level: process.env.LOG_LEVEL ?? 'info' },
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

  app.addHook('onRequest', async (request) => {
    if (SAFE_METHODS.has(request.method)) return;
    if (isMaintenanceActive()) {
      throw new HttpError(
        503,
        'Идёт резервное копирование или восстановление. Попробуйте через минуту.',
        'maintenance_active',
      );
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
  await app.register(mailRoutes, { prefix: '/api' });
  await app.register(backupRoutes, { prefix: '/api' });
  await app.register(departmentRoutes, { prefix: '/api' });
  await app.register(vaultAccessRoutes, { prefix: '/api' });
  await app.register(vaultRoutes, { prefix: '/api' });
  await app.register(noteRoutes, { prefix: '/api' });
  await app.register(searchRoutes, { prefix: '/api' });
  await app.register(attachmentRoutes, { prefix: '/api' });
  await app.register(structureRoutes, { prefix: '/api' });
  await app.register(settingsRoutes, { prefix: '/api' });
  await app.register(avatarRoutes, { prefix: '/api' });
  await app.register(linksRoutes, { prefix: '/api' });
  await app.register(publicBaseRoutes, { prefix: '/api' });

  app.addHook('onClose', async () => {
    stopJobRunner();
  });

  return app;
}
