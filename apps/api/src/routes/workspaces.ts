import type { FastifyInstance, FastifyRequest } from 'fastify';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { z } from 'zod';
import { one, query, withTransaction } from '../db.js';
import { HttpError, parseInput } from '../http.js';
import {
  logAudit,
  requireUser,
  requireWorkspaceRole,
  workspacesFor,
} from '../auth.js';
import { newSessionToken, sha256 } from '../crypto.js';
import { workspaceSlug } from '../slug.js';
import { loadInstanceSettings } from '../instanceSettings.js';
import {
  listPendingInvitations,
  revokeInvitation,
  type InvitationRole,
} from '../invitations.js';
import { sendInvitationMail } from '../mail.js';
import { vaultDir } from '../storage.js';

const createSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название').max(120),
});

const inviteSchema = z.object({
  role: z.enum(['admin', 'editor', 'viewer']).default('editor'),
  email: z.string().trim().email('Укажите корректный адрес почты').max(254).optional(),
});

const INVITE_HOURLY_LIMIT = 20;
const RESEND_HOURLY_LIMIT = 20;

const invitationIdSchema = z.string().uuid('Некорректное приглашение');

/** Shape shared by `POST /invitations` and the resend endpoint. */
function mailStatus(delivery: Awaited<ReturnType<typeof sendInvitationMail>>) {
  return delivery.sent
    ? { sent: true as const }
    : {
        sent: false as const,
        reason: delivery.reason,
        ...(delivery.reason === 'failed'
          ? { error: delivery.error.slice(0, 200) }
          : {}),
      };
}

function requestBaseUrl(request: FastifyRequest): string {
  const origin = request.headers.origin;
  if (origin) {
    try {
      const url = new URL(origin);
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin;
    } catch {
      // Fall through to the proxy headers.
    }
  }
  const forwarded = request.headers['x-forwarded-proto'];
  const proto = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim() || 'https';
  return `${proto}://${request.headers.host ?? 'localhost'}`;
}

const memberRoleSchema = z.object({
  role: z.enum(['admin', 'editor', 'viewer']),
});

type WorkspaceRow = { id: string; name: string; slug: string; kind: 'personal' | 'organization' };

async function organization(userId: string, workspaceId: string): Promise<WorkspaceRow> {
  const workspace = await one<WorkspaceRow>(
    'select id, name, slug, kind from workspaces where id = $1',
    [workspaceId],
  );
  if (!workspace) throw new HttpError(404, 'Пространство не найдено', 'workspace_not_found');
  await requireWorkspaceRole(userId, workspaceId, 'viewer');
  if (workspace.kind !== 'organization') {
    throw new HttpError(400, 'Это личное пространство', 'not_organization');
  }
  return workspace;
}

export default async function workspaceRoutes(app: FastifyInstance): Promise<void> {
  app.post('/workspaces', async (request, reply) => {
    const user = await requireUser(request);
    const body = parseInput(createSchema, request.body);
    const settings = await loadInstanceSettings();
    if (settings.organizationCreation === 'system_admins' && !user.isSystemAdmin) {
      throw new HttpError(
        403,
        'Создавать организации может только администратор Vault',
        'organization_creation_forbidden',
      );
    }
    const workspaceId = crypto.randomUUID();
    const slug = workspaceSlug(body.name, workspaceId);

    await withTransaction(async (client) => {
      await client.query(
        "insert into workspaces (id, name, slug, kind) values ($1, $2, $3, 'organization')",
        [workspaceId, body.name, slug],
      );
      await client.query(
        'insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)',
        [workspaceId, user.id, 'owner'],
      );
    });

    await logAudit(request, user.id, 'workspace.create', 'workspace', {
      name: body.name,
    }, workspaceId);

    return reply.status(201).send({
      workspace: { id: workspaceId, name: body.name, slug, role: 'owner', kind: 'organization' },
      workspaces: await workspacesFor(user.id),
    });
  });

  app.delete('/workspaces/:workspaceId', async (request) => {
    const user = await requireUser(request);
    const { workspaceId } = request.params as { workspaceId: string };
    await organization(user.id, workspaceId);
    const role = await requireWorkspaceRole(user.id, workspaceId, 'admin');
    if (role !== 'owner' && role !== 'admin') {
      throw new HttpError(403, 'Недостаточно прав для удаления организации', 'forbidden');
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
    await logAudit(request, user.id, 'workspace.delete', 'workspace', {
      vaults: vaults.rows.length,
    });

    return { workspaces: await workspacesFor(user.id) };
  });

  app.get('/workspaces/:workspaceId/members', async (request) => {
    const user = await requireUser(request);
    const { workspaceId } = request.params as { workspaceId: string };
    await organization(user.id, workspaceId);

    const result = await query<{
      id: string;
      name: string;
      email: string;
      role: string;
      avatarUpdatedAt: string | null;
    }>(
      `select u.id, u.name, u.email, m.role,
              u.avatar_updated_at as "avatarUpdatedAt"
         from memberships m
         join users u on u.id = m.user_id
        where m.workspace_id = $1
        order by
          case m.role when 'owner' then 0 when 'admin' then 1 when 'editor' then 2 else 3 end,
          u.name asc`,
      [workspaceId],
    );
    return { members: result.rows };
  });

  app.post('/workspaces/:workspaceId/invitations', async (request, reply) => {
    const user = await requireUser(request);
    const { workspaceId } = request.params as { workspaceId: string };
    const workspace = await organization(user.id, workspaceId);
    await requireWorkspaceRole(user.id, workspaceId, 'admin');
    const body = parseInput(inviteSchema, request.body);
    const role = body.role ?? 'editor';

    const recent = await one<{ count: number }>(
      `select count(*)::int as count
         from workspace_invitations
        where created_by = $1 and created_at > now() - interval '1 hour'`,
      [user.id],
    );
    if ((recent?.count ?? 0) >= INVITE_HOURLY_LIMIT) {
      throw new HttpError(
        429,
        'Слишком много приглашений за последний час. Попробуйте позже.',
        'invite_rate_limited',
      );
    }

    const token = newSessionToken();
    const expiresAt = new Date(Date.now() + 7 * 86_400_000);

    await query(
      `insert into workspace_invitations
         (id, workspace_id, token_hash, role, created_by, expires_at, email)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [crypto.randomUUID(), workspaceId, sha256(token), role, user.id, expiresAt, body.email ?? null],
    );

    const delivery = body.email
      ? await sendInvitationMail({
          to: body.email,
          workspaceName: workspace.name,
          inviterName: user.name,
          role,
          link: `${requestBaseUrl(request)}/invite/${token}`,
          expiresAt,
        })
      : null;

    await logAudit(request, user.id, 'workspace.invite.create', 'workspace', {
      role,
      ...(body.email ? { email: body.email } : {}),
      ...(delivery ? { mail: delivery.sent ? 'sent' : delivery.reason } : {}),
    }, workspaceId);

    return reply.status(201).send({
      token,
      role,
      expiresAt: expiresAt.toISOString(),
      path: `/invite/${token}`,
      email: body.email ?? null,
      mail: delivery ? mailStatus(delivery) : null,
    });
  });

  app.get('/workspaces/:workspaceId/invitations', async (request) => {
    const user = await requireUser(request);
    const { workspaceId } = request.params as { workspaceId: string };
    await organization(user.id, workspaceId);
    await requireWorkspaceRole(user.id, workspaceId, 'admin');
    return { invitations: await listPendingInvitations(workspaceId) };
  });

  app.delete('/workspaces/:workspaceId/invitations/:invitationId', async (request) => {
    const user = await requireUser(request);
    const { workspaceId, invitationId } = request.params as {
      workspaceId: string;
      invitationId: string;
    };
    await organization(user.id, workspaceId);
    await requireWorkspaceRole(user.id, workspaceId, 'admin');
    const id = parseInput(invitationIdSchema, invitationId);

    if (!(await revokeInvitation(workspaceId, id))) {
      throw new HttpError(404, 'Приглашение не найдено', 'invitation_not_found');
    }

    await logAudit(request, user.id, 'workspace.invite.revoke', 'workspace', {
      invitationId: id,
    }, workspaceId);
    return { ok: true };
  });

  app.post('/workspaces/:workspaceId/invitations/:invitationId/resend', async (request) => {
    const user = await requireUser(request);
    const { workspaceId, invitationId } = request.params as {
      workspaceId: string;
      invitationId: string;
    };
    const workspace = await organization(user.id, workspaceId);
    await requireWorkspaceRole(user.id, workspaceId, 'admin');
    const id = parseInput(invitationIdSchema, invitationId);

    const invitation = await one<{
      role: InvitationRole;
      email: string | null;
      acceptedAt: string | null;
    }>(
      `select role, email, accepted_at as "acceptedAt"
         from workspace_invitations
        where workspace_id = $1 and id = $2`,
      [workspaceId, id],
    );
    if (!invitation) {
      throw new HttpError(404, 'Приглашение не найдено', 'invitation_not_found');
    }
    if (invitation.acceptedAt) {
      throw new HttpError(409, 'Приглашение уже использовано', 'invitation_used');
    }
    if (!invitation.email) {
      throw new HttpError(
        400,
        'У приглашения нет адреса почты — отправьте ссылку вручную',
        'invitation_has_no_email',
      );
    }

    // The audit trail doubles as the throttle ledger: every resend leaves a row.
    const recent = await one<{ count: number }>(
      `select count(*)::int as count
         from audit_log
        where actor_id = $1
          and action = 'workspace.invite.resend'
          and created_at > now() - interval '1 hour'`,
      [user.id],
    );
    if ((recent?.count ?? 0) >= RESEND_HOURLY_LIMIT) {
      throw new HttpError(
        429,
        'Слишком много повторных отправок за последний час. Попробуйте позже.',
        'resend_rate_limited',
      );
    }

    // A resend always rotates the link: the previous one is dead from now on.
    const token = newSessionToken();
    const expiresAt = new Date(Date.now() + 7 * 86_400_000);
    await query(
      `update workspace_invitations
          set token_hash = $3, expires_at = $4
        where workspace_id = $1 and id = $2`,
      [workspaceId, id, sha256(token), expiresAt],
    );

    const delivery = await sendInvitationMail({
      to: invitation.email,
      workspaceName: workspace.name,
      inviterName: user.name,
      role: invitation.role,
      link: `${requestBaseUrl(request)}/invite/${token}`,
      expiresAt,
    });

    await logAudit(request, user.id, 'workspace.invite.resend', 'workspace', {
      invitationId: id,
      email: invitation.email,
      role: invitation.role,
      mail: delivery.sent ? 'sent' : delivery.reason,
    }, workspaceId);

    return {
      token,
      role: invitation.role,
      expiresAt: expiresAt.toISOString(),
      path: `/invite/${token}`,
      email: invitation.email,
      mail: mailStatus(delivery),
    };
  });

  app.post('/invitations/:token/accept', async (request) => {
    const user = await requireUser(request);
    const { token } = request.params as { token: string };
    if (!token || token.length > 200) {
      throw new HttpError(400, 'Некорректное приглашение', 'invalid_invitation');
    }

    const invitation = await one<{
      id: string;
      workspaceId: string;
      role: 'admin' | 'editor' | 'viewer';
      acceptedAt: string | null;
      expiresAt: string;
    }>(
      `select id, workspace_id as "workspaceId", role, accepted_at as "acceptedAt",
              expires_at as "expiresAt"
         from workspace_invitations
        where token_hash = $1`,
      [sha256(token)],
    );
    if (!invitation) throw new HttpError(404, 'Приглашение не найдено', 'invitation_not_found');
    if (invitation.acceptedAt) {
      throw new HttpError(409, 'Приглашение уже использовано', 'invitation_used');
    }
    if (new Date(invitation.expiresAt).getTime() < Date.now()) {
      throw new HttpError(410, 'Приглашение истекло', 'invitation_expired');
    }

    let acceptedRole: 'admin' | 'editor' | 'viewer' = invitation.role;
    await withTransaction(async (client) => {
      const existing = await client.query<{ role: string }>(
        'select role from memberships where workspace_id = $1 and user_id = $2',
        [invitation.workspaceId, user.id],
      );
      if (existing.rows.length === 0) {
        await client.query(
          'insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)',
          [invitation.workspaceId, user.id, invitation.role],
        );
      } else {
        acceptedRole = existing.rows[0].role as 'admin' | 'editor' | 'viewer';
      }
      await client.query(
        'update workspace_invitations set accepted_at = now(), accepted_by = $1 where id = $2',
        [user.id, invitation.id],
      );
    });
    await logAudit(request, user.id, 'workspace.invite.accept', 'workspace', {
      role: invitation.role,
    }, invitation.workspaceId);

    const workspace = await one<WorkspaceRow>(
      'select id, name, slug, kind from workspaces where id = $1',
      [invitation.workspaceId],
    );
    return {
      workspace: workspace
        ? { ...workspace, role: acceptedRole }
        : null,
      workspaces: await workspacesFor(user.id),
    };
  });

  app.patch('/workspaces/:workspaceId/members/:userId', async (request) => {
    const user = await requireUser(request);
    const { workspaceId, userId } = request.params as { workspaceId: string; userId: string };
    await organization(user.id, workspaceId);
    await requireWorkspaceRole(user.id, workspaceId, 'admin');
    const body = parseInput(memberRoleSchema, request.body);

    const target = await one<{ role: string }>(
      'select role from memberships where workspace_id = $1 and user_id = $2',
      [workspaceId, userId],
    );
    if (!target) throw new HttpError(404, 'Участник не найден', 'member_not_found');
    if (target.role === 'owner') {
      throw new HttpError(403, 'Владельца нельзя изменить', 'owner_immutable');
    }

    await query(
      'update memberships set role = $1 where workspace_id = $2 and user_id = $3',
      [body.role, workspaceId, userId],
    );
    await logAudit(request, user.id, 'workspace.member.role', 'member', {
      userId,
      role: body.role,
    }, workspaceId);
    return { ok: true };
  });

  app.delete('/workspaces/:workspaceId/members/:userId', async (request) => {
    const user = await requireUser(request);
    const { workspaceId, userId } = request.params as { workspaceId: string; userId: string };
    await organization(user.id, workspaceId);
    await requireWorkspaceRole(user.id, workspaceId, 'admin');

    const target = await one<{ role: string }>(
      'select role from memberships where workspace_id = $1 and user_id = $2',
      [workspaceId, userId],
    );
    if (!target) throw new HttpError(404, 'Участник не найден', 'member_not_found');
    if (target.role === 'owner') {
      throw new HttpError(403, 'Владельца нельзя удалить', 'owner_immutable');
    }

    await query('delete from memberships where workspace_id = $1 and user_id = $2', [
      workspaceId,
      userId,
    ]);
    await logAudit(request, user.id, 'workspace.member.remove', 'member', {
      userId,
    }, workspaceId);
    return { ok: true };
  });
}
