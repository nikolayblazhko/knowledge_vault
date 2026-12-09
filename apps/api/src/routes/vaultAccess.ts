import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, query, withTransaction } from '../db.js';
import { HttpError, parseInput } from '../http.js';
import { logAudit, requireUser, requireVaultAccess, requireWorkspaceRole } from '../auth.js';

const accessSchema = z.object({
  accessMode: z.enum(['workspace', 'restricted']),
  departmentId: z.string().uuid().nullable().optional(),
  members: z
    .array(
      z.object({
        userId: z.string().uuid(),
        role: z.enum(['admin', 'editor', 'commenter', 'viewer']),
      }),
    )
    .max(500)
    .default([]),
});

export default async function vaultAccessRoutes(app: FastifyInstance): Promise<void> {
  app.get('/workspaces/:workspaceId/vault-access', async (request) => {
    const user = await requireUser(request);
    const { workspaceId } = request.params as { workspaceId: string };
    await requireWorkspaceRole(user.id, workspaceId, 'admin');
    const result = await query<{
      id: string;
      name: string;
      accessMode: 'workspace' | 'restricted';
      departmentId: string | null;
      departmentName: string | null;
      explicitMembers: number;
    }>(
      `select v.id, v.name, v.access_mode as "accessMode",
              v.department_id as "departmentId", d.name as "departmentName",
              (select count(*)::int from vault_members vm where vm.vault_id = v.id) as "explicitMembers"
         from vaults v
         left join departments d on d.id = v.department_id
        where v.workspace_id = $1
        order by v.name`,
      [workspaceId],
    );
    return { vaults: result.rows };
  });

  app.get('/vaults/:vaultId/access', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'admin');

    const vault = await one<{
      id: string;
      name: string;
      accessMode: 'workspace' | 'restricted';
      departmentId: string | null;
      workspaceId: string;
      workspaceKind: 'personal' | 'organization';
    }>(
      `select v.id, v.name, v.access_mode as "accessMode", v.department_id as "departmentId",
              v.workspace_id as "workspaceId", w.kind as "workspaceKind"
         from vaults v
         join workspaces w on w.id = v.workspace_id
        where v.id = $1`,
      [vaultId],
    );
    if (!vault) throw new HttpError(404, 'Vault не найден', 'vault_not_found');

    const workspaceMembers = await query<{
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
        order by case m.role when 'owner' then 0 when 'admin' then 1 when 'editor' then 2 else 3 end,
                 u.name`,
      [vault.workspaceId],
    );

    const departments = await query<{ id: string; name: string }>(
      'select id, name from departments where workspace_id = $1 order by name',
      [vault.workspaceId],
    );

    const vaultMembers = await query<{
      userId: string;
      name: string;
      email: string;
      role: string;
      avatarUpdatedAt: string | null;
    }>(
      `select vm.user_id as "userId", u.name, u.email, vm.role,
              u.avatar_updated_at as "avatarUpdatedAt"
         from vault_members vm
         join users u on u.id = vm.user_id
        where vm.vault_id = $1
        order by u.name`,
      [vaultId],
    );

    return {
      vault,
      workspaceMembers: workspaceMembers.rows,
      departments: departments.rows,
      members: vaultMembers.rows,
      canManageWorkspace: access.role === 'owner' || access.role === 'admin',
    };
  });

  app.put('/vaults/:vaultId/access', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'admin');
    const body = parseInput(accessSchema, request.body);

    if (body.accessMode === 'workspace' && access.role !== 'owner' && access.role !== 'admin') {
      throw new HttpError(403, 'Открыть vault всей организации может только администратор', 'forbidden');
    }

    if (body.departmentId) {
      const department = await one<{ id: string }>(
        'select id from departments where id = $1 and workspace_id = $2',
        [body.departmentId, access.workspaceId],
      );
      if (!department) {
        throw new HttpError(400, 'Отдел не найден в этой организации', 'department_not_found');
      }
    }

    const members = body.members ?? [];
    for (const member of members) {
      const membership = await one<{ user_id: string }>(
        'select user_id from memberships where workspace_id = $1 and user_id = $2',
        [access.workspaceId, member.userId],
      );
      if (!membership) {
        throw new HttpError(400, 'Пользователь не состоит в организации', 'not_member');
      }
    }

    if (body.accessMode === 'restricted') {
      const workspaceMembership = await one<{ role: string }>(
        'select role from memberships where workspace_id = $1 and user_id = $2',
        [access.workspaceId, user.id],
      );
      if (
        workspaceMembership &&
        workspaceMembership.role !== 'owner' &&
        workspaceMembership.role !== 'admin'
      ) {
        const selfGranted = members.some((member) => member.userId === user.id);
        const departmentGranted = body.departmentId
          ? Boolean(
              await one<{ user_id: string }>(
                'select user_id from department_members where department_id = $1 and user_id = $2',
                [body.departmentId, user.id],
              ),
            )
          : false;
        if (!selfGranted && !departmentGranted) {
          throw new HttpError(
            400,
            'Вы потеряете доступ к vault. Добавьте себя в список или выберите свой отдел.',
            'would_lose_access',
          );
        }
      }
    }

    await withTransaction(async (client) => {
      await client.query(
        'update vaults set access_mode = $1, department_id = $2 where id = $3',
        [body.accessMode, body.departmentId ?? null, vaultId],
      );
      await client.query('delete from vault_members where vault_id = $1', [vaultId]);
      if (body.accessMode === 'restricted') {
        const members = body.members ?? [];
    for (const member of members) {
          await client.query(
            `insert into vault_members (vault_id, user_id, role)
             values ($1, $2, $3)
             on conflict (vault_id, user_id) do update set role = excluded.role`,
            [vaultId, member.userId, member.role],
          );
        }
      }
    });

    await logAudit(request, user.id, 'vault.access.update', 'vault', {
      accessMode: body.accessMode,
      departmentId: body.departmentId ?? null,
      members: members.length,
    }, access.workspaceId);
    return { ok: true };
  });
}
