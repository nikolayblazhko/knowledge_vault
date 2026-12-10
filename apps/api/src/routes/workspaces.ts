import type { FastifyInstance, FastifyRequest } from 'fastify';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { z } from 'zod';
import { one, query, withTransaction } from '../db.js';
import { HttpError, parseInput } from '../http.js';
import {
  logAudit,
  requireDepartmentRole,
  requireUser,
  requireVaultAccess,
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

const DEPARTMENT_INVITE_ROLES = ['head', 'editor', 'viewer'] as const;
const VAULT_INVITE_ROLES = ['admin', 'editor', 'commenter', 'viewer'] as const;
const WORKSPACE_INVITE_ROLES = ['admin', 'editor', 'viewer'] as const;

const inviteSchema = z
  .object({
    role: z
      .enum(['admin', 'editor', 'viewer', 'head', 'commenter'])
      .default('editor'),
    email: z.string().trim().email('Укажите корректный адрес почты').max(254).optional(),
    departmentId: z.string().uuid('Некорректный отдел').optional(),
    vaultId: z.string().uuid('Некорректный репозиторий').optional(),
  })
  .superRefine((value, ctx) => {
    if (value.departmentId && value.vaultId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Приглашение может вести только в один отдел или репозиторий',
      });
      return;
    }
    if (
      !value.departmentId &&
      !value.vaultId &&
      !(WORKSPACE_INVITE_ROLES as readonly string[]).includes(value.role)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['role'],
        message: 'Для организации доступны роли «Администратор», «Редактор» и «Читатель»',
      });
    }
    if (
      value.departmentId &&
      !(DEPARTMENT_INVITE_ROLES as readonly string[]).includes(value.role)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['role'],
        message: 'Для отдела доступны роли «Руководитель», «Редактор» и «Читатель»',
      });
    }
    if (
      value.vaultId &&
      !(VAULT_INVITE_ROLES as readonly string[]).includes(value.role)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['role'],
        message: 'Для репозитория доступны роли «Администратор», «Редактор», «Комментатор» и «Читатель»',
      });
    }
  });

const invitationScopeQuerySchema = z
  .object({
    departmentId: z.string().uuid('Некорректный отдел').optional(),
    vaultId: z.string().uuid('Некорректный репозиторий').optional(),
  })
  .refine((value) => !(value.departmentId && value.vaultId), {
    message: 'Укажите только отдел или только репозиторий',
  });

const INVITE_HOURLY_LIMIT = 20;
const RESEND_HOURLY_LIMIT = 20;

/** Used only to avoid downgrading an existing scoped role on acceptance. */
const ROLE_WEIGHT: Record<string, number> = {
  viewer: 1,
  commenter: 2,
  editor: 3,
  admin: 4,
  head: 5,
};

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

type InvitationScope =
  | { kind: 'department'; id: string; name: string }
  | { kind: 'vault'; id: string; name: string };

type ScopedInvitationRow = {
  id: string;
  workspaceId: string;
  role: InvitationRole;
  scopeRole: string | null;
  departmentId: string | null;
  vaultId: string | null;
  email: string | null;
  expiresAt: string;
  acceptedAt: string | null;
};

async function departmentTarget(workspaceId: string, departmentId: string) {
  const department = await one<{ id: string; name: string }>(
    'select id, name from departments where id = $1 and workspace_id = $2',
    [departmentId, workspaceId],
  );
  if (!department) {
    throw new HttpError(404, 'Отдел не найден', 'department_not_found');
  }
  return department;
}

async function vaultTarget(workspaceId: string, vaultId: string) {
  const vault = await one<{ id: string; name: string }>(
    'select id, name from vaults where id = $1 and workspace_id = $2',
    [vaultId, workspaceId],
  );
  if (!vault) {
    throw new HttpError(404, 'Репозиторий не найден', 'vault_not_found');
  }
  return vault;
}

/** Resolves and authorizes the scope a manager wants to invite into. */
async function requireInvitationScopeManager(
  userId: string,
  workspaceId: string,
  scope: { departmentId?: string | null; vaultId?: string | null },
): Promise<InvitationScope | null> {
  if (scope.departmentId) {
    const department = await departmentTarget(workspaceId, scope.departmentId);
    await requireDepartmentRole(userId, department.id, 'head');
    return { kind: 'department', ...department };
  }
  if (scope.vaultId) {
    const vault = await vaultTarget(workspaceId, scope.vaultId);
    await requireVaultAccess(userId, vault.id, 'admin');
    return { kind: 'vault', ...vault };
  }
  await requireWorkspaceRole(userId, workspaceId, 'admin');
  return null;
}

async function invitationInWorkspace(
  workspaceId: string,
  invitationId: string,
): Promise<ScopedInvitationRow> {
  const invitation = await one<ScopedInvitationRow>(
    `select id::text as id,
            workspace_id as "workspaceId",
            role,
            scope_role as "scopeRole",
            department_id as "departmentId",
            vault_id as "vaultId",
            email,
            expires_at as "expiresAt",
            accepted_at as "acceptedAt"
       from workspace_invitations
      where id = $1 and workspace_id = $2`,
    [invitationId, workspaceId],
  );
  if (!invitation) {
    throw new HttpError(404, 'Приглашение не найдено', 'invitation_not_found');
  }
  return invitation;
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
    const body = parseInput(inviteSchema, request.body);
    const scope = await requireInvitationScopeManager(user.id, workspaceId, body);

    // A scoped invitation always grants the least workspace role: access comes
    // from the department or the repository, not from the organization.
    const role: InvitationRole = scope ? 'viewer' : (body.role as InvitationRole);
    const scopeRole = scope ? body.role : null;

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
         (id, workspace_id, token_hash, role, created_by, expires_at, email,
          department_id, vault_id, scope_role)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        crypto.randomUUID(),
        workspaceId,
        sha256(token),
        role,
        user.id,
        expiresAt,
        body.email ?? null,
        scope?.kind === 'department' ? scope.id : null,
        scope?.kind === 'vault' ? scope.id : null,
        scopeRole,
      ],
    );

    const delivery = body.email
      ? await sendInvitationMail({
          to: body.email,
          workspaceName: workspace.name,
          inviterName: user.name,
          role: scopeRole ?? role,
          link: `${requestBaseUrl(request)}/invite/${token}`,
          expiresAt,
          ...(scope ? { scope: { kind: scope.kind, name: scope.name } } : {}),
        })
      : null;

    await logAudit(request, user.id, 'workspace.invite.create', 'workspace', {
      role,
      ...(scope
        ? { scope: scope.kind, scopeId: scope.id, scopeName: scope.name, scopeRole }
        : {}),
      ...(body.email ? { email: body.email } : {}),
      ...(delivery ? { mail: delivery.sent ? 'sent' : delivery.reason } : {}),
    }, workspaceId);

    return reply.status(201).send({
      token,
      role,
      scopeRole,
      departmentId: scope?.kind === 'department' ? scope.id : null,
      vaultId: scope?.kind === 'vault' ? scope.id : null,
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
    const scope = parseInput(invitationScopeQuerySchema, request.query ?? {});
    await requireInvitationScopeManager(user.id, workspaceId, scope);
    return {
      invitations: await listPendingInvitations(workspaceId, {
        ...(scope.departmentId ? { departmentId: scope.departmentId } : {}),
        ...(scope.vaultId ? { vaultId: scope.vaultId } : {}),
      }),
    };
  });

  app.delete('/workspaces/:workspaceId/invitations/:invitationId', async (request) => {
    const user = await requireUser(request);
    const { workspaceId, invitationId } = request.params as {
      workspaceId: string;
      invitationId: string;
    };
    await organization(user.id, workspaceId);
    const id = parseInput(invitationIdSchema, invitationId);
    const invitation = await invitationInWorkspace(workspaceId, id);
    await requireInvitationScopeManager(user.id, workspaceId, invitation);

    if (!(await revokeInvitation(workspaceId, id))) {
      throw new HttpError(404, 'Приглашение не найдено', 'invitation_not_found');
    }

    await logAudit(request, user.id, 'workspace.invite.revoke', 'workspace', {
      invitationId: id,
      ...(invitation.departmentId ? { scope: 'department', scopeId: invitation.departmentId } : {}),
      ...(invitation.vaultId ? { scope: 'vault', scopeId: invitation.vaultId } : {}),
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
    const id = parseInput(invitationIdSchema, invitationId);

    const invitation = await invitationInWorkspace(workspaceId, id);
    const scope = await requireInvitationScopeManager(user.id, workspaceId, invitation);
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
      role: invitation.scopeRole ?? invitation.role,
      link: `${requestBaseUrl(request)}/invite/${token}`,
      expiresAt,
      ...(scope ? { scope: { kind: scope.kind, name: scope.name } } : {}),
    });

    await logAudit(request, user.id, 'workspace.invite.resend', 'workspace', {
      invitationId: id,
      email: invitation.email,
      role: invitation.role,
      ...(scope ? { scope: scope.kind, scopeId: scope.id, scopeRole: invitation.scopeRole } : {}),
      mail: delivery.sent ? 'sent' : delivery.reason,
    }, workspaceId);

    return {
      token,
      role: invitation.role,
      scopeRole: invitation.scopeRole,
      departmentId: invitation.departmentId,
      vaultId: invitation.vaultId,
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
      scopeRole: string | null;
      departmentId: string | null;
      departmentName: string | null;
      vaultId: string | null;
      vaultName: string | null;
      acceptedAt: string | null;
      expiresAt: string;
    }>(
      `select i.id, i.workspace_id as "workspaceId", i.role,
              i.scope_role as "scopeRole",
              i.department_id as "departmentId", d.name as "departmentName",
              i.vault_id as "vaultId", v.name as "vaultName",
              i.accepted_at as "acceptedAt", i.expires_at as "expiresAt"
         from workspace_invitations i
         left join departments d on d.id = i.department_id
         left join vaults v on v.id = i.vault_id
        where i.token_hash = $1`,
      [sha256(token)],
    );
    if (!invitation) throw new HttpError(404, 'Приглашение не найдено', 'invitation_not_found');
    if (invitation.acceptedAt) {
      throw new HttpError(409, 'Приглашение уже использовано', 'invitation_used');
    }
    if (new Date(invitation.expiresAt).getTime() < Date.now()) {
      throw new HttpError(410, 'Приглашение истекло', 'invitation_expired');
    }

    const scoped = invitation.departmentId !== null || invitation.vaultId !== null;
    let acceptedRole: 'admin' | 'editor' | 'viewer' = scoped ? 'viewer' : invitation.role;
    await withTransaction(async (client) => {
      const existing = await client.query<{ role: string }>(
        'select role from memberships where workspace_id = $1 and user_id = $2',
        [invitation.workspaceId, user.id],
      );
      if (existing.rows.length === 0) {
        await client.query(
          'insert into memberships (workspace_id, user_id, role) values ($1, $2, $3)',
          [invitation.workspaceId, user.id, acceptedRole],
        );
      } else {
        acceptedRole = existing.rows[0].role as 'admin' | 'editor' | 'viewer';
      }

      // A scoped invitation only raises the role inside its scope; an existing
      // higher role is never downgraded by accepting a link.
      if (invitation.departmentId && invitation.scopeRole) {
        const current = await client.query<{ role: string }>(
          'select role from department_members where department_id = $1 and user_id = $2',
          [invitation.departmentId, user.id],
        );
        if (current.rows.length === 0) {
          await client.query(
            'insert into department_members (department_id, user_id, role) values ($1, $2, $3)',
            [invitation.departmentId, user.id, invitation.scopeRole],
          );
        } else if (ROLE_WEIGHT[invitation.scopeRole] > ROLE_WEIGHT[current.rows[0].role]) {
          await client.query(
            'update department_members set role = $3 where department_id = $1 and user_id = $2',
            [invitation.departmentId, user.id, invitation.scopeRole],
          );
        }
      }

      if (invitation.vaultId && invitation.scopeRole) {
        const current = await client.query<{
          vaultRole: string | null;
          departmentRole: string | null;
          workspaceRole: string | null;
          accessMode: string;
        }>(
          `select vm.role as "vaultRole",
                  case dm.role
                    when 'head' then 'admin'
                    when 'editor' then 'editor'
                    when 'viewer' then 'viewer'
                  end as "departmentRole",
                  m.role as "workspaceRole",
                  v.access_mode as "accessMode"
             from vaults v
             left join vault_members vm on vm.vault_id = v.id and vm.user_id = $2
             left join department_members dm
               on dm.department_id = v.department_id and dm.user_id = $2
             left join memberships m
               on m.workspace_id = v.workspace_id and m.user_id = $2
            where v.id = $1`,
          [invitation.vaultId, user.id],
        );
        const row = current.rows[0];
        // Explicit vault membership wins over a department role. Compare the
        // invitation with the role the user effectively has now, so accepting
        // a link never lowers access (e.g. a department editor following a
        // "viewer" link must stay an editor).
        const effectiveRole = row
          ? row.workspaceRole === 'owner' || row.workspaceRole === 'admin'
            ? 'admin'
            : row.accessMode === 'workspace'
              ? row.workspaceRole
              : row.vaultRole ?? row.departmentRole
          : null;
        if (!effectiveRole || ROLE_WEIGHT[invitation.scopeRole] > ROLE_WEIGHT[effectiveRole]) {
          if (row?.vaultRole) {
            await client.query(
              'update vault_members set role = $3 where vault_id = $1 and user_id = $2',
              [invitation.vaultId, user.id, invitation.scopeRole],
            );
          } else {
            await client.query(
              'insert into vault_members (vault_id, user_id, role) values ($1, $2, $3)',
              [invitation.vaultId, user.id, invitation.scopeRole],
            );
          }
        }
      }

      await client.query(
        'update workspace_invitations set accepted_at = now(), accepted_by = $1 where id = $2',
        [user.id, invitation.id],
      );
    });
    const scope = invitation.departmentId
      ? {
          kind: 'department' as const,
          id: invitation.departmentId,
          name: invitation.departmentName,
          role: invitation.scopeRole,
        }
      : invitation.vaultId
        ? {
            kind: 'vault' as const,
            id: invitation.vaultId,
            name: invitation.vaultName,
            role: invitation.scopeRole,
          }
        : null;
    await logAudit(request, user.id, 'workspace.invite.accept', 'workspace', {
      role: scoped ? 'viewer' : invitation.role,
      ...(scope
        ? { scope: scope.kind, scopeId: scope.id, scopeRole: invitation.scopeRole }
        : {}),
    }, invitation.workspaceId);

    const workspace = await one<WorkspaceRow>(
      'select id, name, slug, kind from workspaces where id = $1',
      [invitation.workspaceId],
    );
    return {
      workspace: workspace
        ? { ...workspace, role: acceptedRole }
        : null,
      scope,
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
