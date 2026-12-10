import type { FastifyReply, FastifyRequest } from 'fastify';
import crypto from 'node:crypto';
import { env } from './env.js';
import { query, one } from './db.js';
import { HttpError } from './http.js';
import { recordAudit } from './audit.js';
import { newSessionToken, sha256 } from './crypto.js';
import { sessionTtlDays } from './instanceSettings.js';

export const SESSION_COOKIE = 'vault_session';

export type Role = 'owner' | 'admin' | 'editor' | 'commenter' | 'viewer';

const ROLE_WEIGHT: Record<Role, number> = {
  viewer: 1,
  commenter: 2,
  editor: 3,
  admin: 4,
  owner: 5,
};

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  isSystemAdmin: boolean;
  avatarUpdatedAt: string | null;
};

export type WorkspaceSummary = {
  id: string;
  name: string;
  slug: string;
  role: Role;
  kind: 'personal' | 'organization';
  vaultsCount?: number;
  pendingInvitations?: number;
};

export async function createSession(
  userId: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = newSessionToken();
  const ttlDays = await sessionTtlDays();
  const expiresAt = new Date(Date.now() + ttlDays * 86_400_000);
  await query(
    'insert into sessions (id, user_id, token_hash, expires_at) values ($1, $2, $3, $4)',
    [crypto.randomUUID(), userId, sha256(token), expiresAt],
  );
  return { token, expiresAt };
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  expiresAt: Date,
): void {
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: env.cookieSecure,
    expires: expiresAt,
  });
}

export async function currentUser(
  request: FastifyRequest,
): Promise<SessionUser | null> {
  const token = request.cookies[SESSION_COOKIE];
  if (!token) return null;
  return one<SessionUser>(
    `select u.id, u.email, u.name, u.is_system_admin as "isSystemAdmin",
            u.avatar_updated_at as "avatarUpdatedAt"
       from sessions s
       join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()`,
    [sha256(token)],
  );
}

export async function requireUser(request: FastifyRequest): Promise<SessionUser> {
  const user = await currentUser(request);
  if (!user) throw new HttpError(401, 'Нужно войти в систему', 'unauthorized');
  return user;
}

export async function workspacesFor(userId: string): Promise<WorkspaceSummary[]> {
  const result = await query<WorkspaceSummary>(
    `select w.id, w.name, w.slug, m.role, w.kind,
            (select count(*)::int from vaults v where v.workspace_id = w.id) as "vaultsCount",
            case when m.role in ('owner', 'admin') then
              (select count(*)::int from workspace_invitations i
                where i.workspace_id = w.id
                  and i.department_id is null
                  and i.vault_id is null
                  and i.accepted_at is null
                  and i.expires_at > now())
            else 0 end as "pendingInvitations"
       from memberships m
       join workspaces w on w.id = m.workspace_id
      where m.user_id = $1
      order by w.created_at asc`,
    [userId],
  );
  return result.rows;
}

export async function requireSystemAdmin(userId: string): Promise<void> {
  const row = await one<{ isSystemAdmin: boolean }>(
    'select is_system_admin as "isSystemAdmin" from users where id = $1',
    [userId],
  );
  if (!row?.isSystemAdmin) {
    throw new HttpError(403, 'Нужны права администратора Vault', 'forbidden');
  }
}

export async function requireWorkspaceRole(
  userId: string,
  workspaceId: string,
  minRole: Role,
): Promise<Role> {
  const membership = await one<{ role: Role }>(
    'select role from memberships where user_id = $1 and workspace_id = $2',
    [userId, workspaceId],
  );
  if (!membership) {
    throw new HttpError(404, 'Пространство не найдено', 'workspace_not_found');
  }
  if (ROLE_WEIGHT[membership.role] < ROLE_WEIGHT[minRole]) {
    throw new HttpError(403, 'Недостаточно прав для этого действия', 'forbidden');
  }
  return membership.role;
}

export type VaultAccess = {
  vaultId: string;
  workspaceId: string;
  role: Role;
  name: string;
  repoUrl: string | null;
  provider: string;
  defaultBranch: string;
  tokenEnc: string | null;
  sshPublicKey: string | null;
  sshPrivateEnc: string | null;
  sshFingerprint: string | null;
  syncState: string;
};

export async function requireVaultAccess(
  userId: string,
  vaultId: string,
  minRole: Role,
): Promise<VaultAccess> {
  const row = await one<VaultAccess & { role: Role | null }>(
    `select v.id as "vaultId", v.workspace_id as "workspaceId", v.name, v.repo_url as "repoUrl",
            v.provider, v.default_branch as "defaultBranch", v.token_enc as "tokenEnc",
            v.ssh_public_key as "sshPublicKey", v.ssh_private_enc as "sshPrivateEnc",
            v.ssh_fingerprint as "sshFingerprint",
            v.sync_state as "syncState",
            coalesce(
              case when wm.role in ('owner', 'admin') then wm.role end,
              case when v.access_mode = 'workspace' then wm.role end,
              vm.role,
              case dm.role
                when 'head' then 'admin'
                when 'editor' then 'editor'
                when 'viewer' then 'viewer'
              end
            ) as role
       from vaults v
       join memberships wm on wm.workspace_id = v.workspace_id
       left join vault_members vm on vm.vault_id = v.id and vm.user_id = $2
       left join department_members dm on dm.department_id = v.department_id and dm.user_id = $2
      where v.id = $1 and wm.user_id = $2`,
    [vaultId, userId],
  );
  if (!row || !row.role) throw new HttpError(404, 'Vault не найден', 'vault_not_found');
  if (ROLE_WEIGHT[row.role] < ROLE_WEIGHT[minRole]) {
    throw new HttpError(403, 'Недостаточно прав для этого действия', 'forbidden');
  }
  return row as VaultAccess & { role: Role };
}

export type AccessibleVault = { id: string; name: string };

/**
 * All vaults of a workspace the user can read. Uses the same role resolution as
 * requireVaultAccess so workspace-wide search never returns a note the user
 * could not open directly.
 */
export async function accessibleVaults(
  userId: string,
  workspaceId: string,
): Promise<AccessibleVault[]> {
  const result = await query<AccessibleVault>(
    `select access.id, access.name
       from (
         select v.id, v.name,
                coalesce(
                  case when wm.role in ('owner', 'admin') then wm.role end,
                  case when v.access_mode = 'workspace' then wm.role end,
                  vm.role,
                  case dm.role
                    when 'head' then 'admin'
                    when 'editor' then 'editor'
                    when 'viewer' then 'viewer'
                  end
                ) as role
           from vaults v
           join memberships wm on wm.workspace_id = v.workspace_id
           left join vault_members vm on vm.vault_id = v.id and vm.user_id = $2
           left join department_members dm on dm.department_id = v.department_id and dm.user_id = $2
          where v.workspace_id = $1 and wm.user_id = $2
       ) access
      where access.role is not null
      order by access.name asc`,
    [workspaceId, userId],
  );
  return result.rows;
}

export function acceptsRole(role: Role, minRole: Role): boolean {
  return ROLE_WEIGHT[role] >= ROLE_WEIGHT[minRole];
}

export async function logAudit(
  request: FastifyRequest,
  actorId: string | null,
  action: string,
  entity: string,
  meta: Record<string, unknown> = {},
  workspaceId: string | null = null,
): Promise<void> {
  await recordAudit({
    actorId,
    action,
    entity,
    meta,
    workspaceId,
    ip: request.ip,
    ua: request.headers['user-agent'] ?? null,
    log: request.log,
  });
}


export type DepartmentRole = 'head' | 'editor' | 'viewer';

const DEPARTMENT_WEIGHT: Record<DepartmentRole, number> = {
  viewer: 1,
  editor: 2,
  head: 3,
};

export async function requireDepartmentRole(
  userId: string,
  departmentId: string,
  minRole: DepartmentRole,
): Promise<{ workspaceId: string; role: DepartmentRole }> {
  const row = await one<{
    workspaceId: string;
    workspaceRole: Role;
    departmentRole: DepartmentRole | null;
  }>(
    `select d.workspace_id as "workspaceId", wm.role as "workspaceRole",
            dm.role as "departmentRole"
       from departments d
       join memberships wm on wm.workspace_id = d.workspace_id and wm.user_id = $2
       left join department_members dm
         on dm.department_id = d.id and dm.user_id = $2
      where d.id = $1`,
    [departmentId, userId],
  );
  if (!row) throw new HttpError(404, 'Отдел не найден', 'department_not_found');
  const role: DepartmentRole =
    row.workspaceRole === 'owner' || row.workspaceRole === 'admin'
      ? 'head'
      : row.departmentRole ?? 'viewer';
  if (!row.departmentRole && row.workspaceRole !== 'owner' && row.workspaceRole !== 'admin') {
    throw new HttpError(404, 'Отдел не найден', 'department_not_found');
  }
  if (DEPARTMENT_WEIGHT[role] < DEPARTMENT_WEIGHT[minRole]) {
    throw new HttpError(403, 'Недостаточно прав для этого действия', 'forbidden');
  }
  return { workspaceId: row.workspaceId, role };
}
