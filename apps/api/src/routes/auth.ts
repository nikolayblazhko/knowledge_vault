import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import { one, query, withTransaction } from '../db.js';
import { hashPassword, sha256, verifyPassword } from '../crypto.js';
import { HttpError, parseInput } from '../http.js';
import { workspaceSlug } from '../slug.js';
import {
  SESSION_COOKIE,
  createSession,
  currentUser,
  logAudit,
  requireUser,
  setSessionCookie,
  workspacesFor,
} from '../auth.js';

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Некорректный email'),
  password: z.string().min(8, 'Пароль должен быть не короче 8 символов').max(200),
  name: z.string().trim().min(1, 'Укажите имя').max(80),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Некорректный email'),
  password: z.string().min(1, 'Введите пароль').max(200),
});

export default async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post('/auth/register', async (request, reply) => {
    const body = parseInput(registerSchema, request.body);

    const existing = await one<{ id: string }>('select id from users where email = $1', [
      body.email,
    ]);
    if (existing) {
      throw new HttpError(409, 'Пользователь с таким email уже существует', 'email_taken');
    }

    const userId = crypto.randomUUID();
    const workspaceId = crypto.randomUUID();
    const passwordHash = await hashPassword(body.password);
    const existingAdmin = await one<{ id: string }>(
      'select id from users where is_system_admin limit 1',
    );
    const isSystemAdmin = !existingAdmin;

    await withTransaction(async (client) => {
      await client.query(
        `insert into users (id, email, name, password_hash, is_system_admin)
         values ($1, $2, $3, $4, $5)`,
        [userId, body.email, body.name, passwordHash, isSystemAdmin],
      );
      await client.query(
        "insert into workspaces (id, name, slug, kind) values ($1, $2, $3, 'personal')",
        [workspaceId, 'Личное пространство', workspaceSlug('Личное пространство', workspaceId)],
      );
      await client.query(
        'insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)',
        [workspaceId, userId, 'owner'],
      );
    });

    const session = await createSession(userId);
    setSessionCookie(reply, session.token, session.expiresAt);
    await logAudit(request, userId, 'user.register', 'user', { email: body.email }, workspaceId);

    return reply.status(201).send({
      user: {
        id: userId,
        email: body.email,
        name: body.name,
        isSystemAdmin,
      },
      workspaces: await workspacesFor(userId),
    });
  });

  app.post('/auth/login', async (request, reply) => {
    const body = parseInput(loginSchema, request.body);

    const user = await one<{
      id: string;
      email: string;
      name: string;
      password_hash: string;
      isSystemAdmin: boolean;
    }>(
      'select id, email, name, password_hash, is_system_admin as "isSystemAdmin" from users where email = $1',
      [body.email],
    );

    if (!user || !(await verifyPassword(body.password, user.password_hash))) {
      throw new HttpError(401, 'Неверный email или пароль', 'invalid_credentials');
    }

    const session = await createSession(user.id);
    setSessionCookie(reply, session.token, session.expiresAt);
    await logAudit(request, user.id, 'user.login', 'user', { email: user.email });

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        isSystemAdmin: user.isSystemAdmin,
      },
      workspaces: await workspacesFor(user.id),
    };
  });

  app.post('/auth/logout', async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    if (token) {
      await query('delete from sessions where token_hash = $1', [sha256(token)]);
    }
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/me', async (request) => {
    // Session probe: anonymous visitors get 200 with a null user, so the SPA
    // can decide between the login screen and the workspace without a 401.
    const user = await currentUser(request);
    if (!user) return { user: null, workspaces: [] };
    return { user, workspaces: await workspacesFor(user.id) };
  });
}
