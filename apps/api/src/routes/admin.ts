import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { z } from 'zod';
import { one, query, withTransaction } from '../db.js';
import { HttpError, parseInput } from '../http.js';
import { SESSION_COOKIE, logAudit, requireSystemAdmin, requireUser } from '../auth.js';
import { hashPassword, sha256 } from '../crypto.js';
import { listAuditEntries } from '../audit.js';
import {
  assertPasswordLength,
  assertRegistrationDomain,
  instanceSettingsPatchSchema,
  loadInstanceSettings,
  saveInstanceSettings,
} from '../instanceSettings.js';
import { workspaceSlug } from '../slug.js';
import { vaultDir } from '../storage.js';

const systemAdminSchema = z.object({
  enabled: z.boolean(),
});

const createUserSchema = z.object({
  name: z.string().trim().min(1, 'Укажите имя').max(120),
  email: z.string().trim().toLowerCase().email('Некорректный email'),
  password: z.string().max(200),
  isSystemAdmin: z.boolean().optional(),
});

const auditDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => new Date(value).toISOString().slice(0, 10) === value, {
    message: 'Укажите дату в формате ГГГГ-ММ-ДД',
  });

const auditQuerySchema = z.object({
  cursor: z.string().regex(/^\d+$/).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  action: z.string().trim().min(1).max(80).optional(),
  actorId: z.string().uuid().optional(),
  workspaceId: z.string().uuid().optional(),
  from: auditDateSchema.optional(),
  to: auditDateSchema.optional(),
  search: z.string().trim().min(1).max(120).optional(),
});

export default async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.get('/admin/overview', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    const result = await one<{
      users: number;
      organizations: number;
      personal: number;
      vaults: number;
      notes: number;
    }>(
      `select
         (select count(*)::int from users) as users,
         (select count(*)::int from workspaces where kind = 'organization') as organizations,
         (select count(*)::int from workspaces where kind = 'personal') as personal,
         (select count(*)::int from vaults) as vaults,
         (select count(*)::int from notes) as notes`,
    );
    return result ?? { users: 0, organizations: 0, personal: 0, vaults: 0, notes: 0 };
  });

  app.get('/admin/workspaces', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    const result = await query<{
      id: string;
      name: string;
      kind: string;
      createdAt: string;
      members: number;
      vaults: number;
      ownerName: string | null;
      ownerEmail: string | null;
    }>(
      `select w.id, w.name, w.kind, w.created_at as "createdAt",
              (select count(*)::int from memberships m where m.workspace_id = w.id) as members,
              (select count(*)::int from vaults v where v.workspace_id = w.id) as vaults,
              owner.name as "ownerName", owner.email as "ownerEmail"
         from workspaces w
         left join memberships om on om.workspace_id = w.id and om.role = 'owner'
         left join users owner on owner.id = om.user_id
        where w.kind = 'organization'
        order by w.created_at desc`,
    );
    return { workspaces: result.rows };
  });

  app.get('/admin/users', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    const result = await query<{
      id: string;
      name: string;
      email: string;
      isSystemAdmin: boolean;
      createdAt: string;
      workspaces: number;
      avatarUpdatedAt: string | null;
    }>(
      `select u.id, u.name, u.email, u.is_system_admin as "isSystemAdmin",
              u.created_at as "createdAt",
              u.avatar_updated_at as "avatarUpdatedAt",
              (select count(*)::int from memberships m where m.user_id = u.id) as workspaces
         from users u
        order by u.created_at asc`,
    );
    return { users: result.rows };
  });

  app.post('/admin/users', async (request, reply) => {
    const actor = await requireUser(request);
    await requireSystemAdmin(actor.id);
    const body = parseInput(createUserSchema, request.body);
    const settings = await loadInstanceSettings();
    assertRegistrationDomain(body.email, settings);
    assertPasswordLength(body.password, settings);

    const existing = await one<{ id: string }>('select id from users where email = $1', [
      body.email,
    ]);
    if (existing) {
      throw new HttpError(409, 'Пользователь с таким email уже существует', 'email_taken');
    }

    const userId = crypto.randomUUID();
    const workspaceId = crypto.randomUUID();
    const passwordHash = await hashPassword(body.password);
    const isSystemAdmin = body.isSystemAdmin ?? false;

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

    await logAudit(request, actor.id, 'system.user.create', 'user', {
      userId,
      email: body.email,
      systemAdmin: isSystemAdmin,
    });

    return reply.status(201).send({
      user: {
        id: userId,
        name: body.name,
        email: body.email,
        isSystemAdmin,
        avatarUpdatedAt: null,
      },
    });
  });

  app.patch('/admin/users/:userId/system-admin', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    const { userId } = request.params as { userId: string };
    const body = parseInput(systemAdminSchema, request.body);

    const target = await one<{ id: string; isSystemAdmin: boolean }>(
      'select id, is_system_admin as "isSystemAdmin" from users where id = $1',
      [userId],
    );
    if (!target) throw new HttpError(404, 'Пользователь не найден', 'user_not_found');

    if (!body.enabled && target.isSystemAdmin) {
      const admins = await one<{ count: number }>(
        'select count(*)::int as count from users where is_system_admin',
      );
      if ((admins?.count ?? 0) <= 1) {
        throw new HttpError(409, 'Нельзя убрать последнего администратора Vault', 'last_admin');
      }
    }

    await query('update users set is_system_admin = $1 where id = $2', [
      body.enabled,
      userId,
    ]);
    await logAudit(request, user.id, 'system.user.role', 'user', {
      userId,
      systemAdmin: body.enabled,
    });
    return { ok: true };
  });

  app.delete('/admin/workspaces/:workspaceId', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    const { workspaceId } = request.params as { workspaceId: string };

    const workspace = await one<{ id: string; kind: string; name: string }>(
      'select id, kind, name from workspaces where id = $1',
      [workspaceId],
    );
    if (!workspace) throw new HttpError(404, 'Пространство не найдено', 'workspace_not_found');
    if (workspace.kind !== 'organization') {
      throw new HttpError(400, 'Удалять можно только организации', 'not_organization');
    }

    const vaults = await query<{ id: string }>('select id from vaults where workspace_id = $1', [
      workspaceId,
    ]);
    await query('delete from workspaces where id = $1', [workspaceId]);
    await Promise.all(
      vaults.rows.map((vault) =>
        fs.rm(vaultDir(vault.id), { recursive: true, force: true }).catch(() => undefined),
      ),
    );
    await logAudit(request, user.id, 'system.workspace.delete', 'workspace', {
      name: workspace.name,
      vaults: vaults.rows.length,
    });
    return { ok: true };
  });

  app.get('/admin/audit', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    const filters = parseInput(auditQuerySchema, request.query);
    return listAuditEntries({
      cursor: filters.cursor,
      limit: filters.limit ?? 50,
      action: filters.action,
      actorId: filters.actorId,
      workspaceId: filters.workspaceId,
      from: filters.from,
      to: filters.to,
      search: filters.search,
    });
  });

  app.get('/admin/settings', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    return { settings: await loadInstanceSettings() };
  });

  app.patch('/admin/settings', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    const patch = parseInput(instanceSettingsPatchSchema, request.body);
    const settings = await saveInstanceSettings(patch, user.id);
    await logAudit(request, user.id, 'system.settings.update', 'system', patch);
    return { settings };
  });

  app.post('/admin/sessions/revoke-others', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    const token = request.cookies[SESSION_COOKIE];
    const currentHash = token ? sha256(token) : '';
    const revoked = await query(
      'delete from sessions where user_id = $1 and token_hash <> $2',
      [user.id, currentHash],
    );
    await logAudit(request, user.id, 'system.sessions.revoke', 'user', {
      sessionsRevoked: revoked.rowCount ?? 0,
    });
    return { ok: true, sessionsRevoked: revoked.rowCount ?? 0 };
  });
}
