import type { FastifyReply, FastifyRequest } from 'fastify';
import crypto from 'node:crypto';
import { env } from './env.js';
import { query, one } from './db.js';
import { HttpError } from './http.js';
import { newSessionToken, sha256 } from './crypto.js';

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
};

export type WorkspaceSummary = {
  id: string;
  name: string;
  role: Role;
  kind: 'personal' | 'organization';
  vaultsCount?: number;
};

export async function createSession(
  userId: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + env.sessionTtlDays * 86_400_000);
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
    `select u.id, u.email, u.name, u.is_system_admin as "isSystemAdmin"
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
    `select w.id, w.name, m.role, w.kind,
            (select count(*)::int from vaults v where v.workspace_id = w.id) as "vaultsCount"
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
    throw new HttpError(403, 'Нужны права администратора системы', 'forbidden');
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
  const row = await one<VaultAccess & { role: Role }>(
    `select v.id as "vaultId", v.workspace_id as "workspaceId", v.name, v.repo_url as "repoUrl",
            v.provider, v.default_branch as "defaultBranch", v.token_enc as "tokenEnc",
            v.ssh_public_key as "sshPublicKey", v.ssh_private_enc as "sshPrivateEnc",
            v.ssh_fingerprint as "sshFingerprint",
            v.sync_state as "syncState", m.role
       from vaults v
       join memberships m on m.workspace_id = v.workspace_id
      where v.id = $1 and m.user_id = $2`,
    [vaultId, userId],
  );
  if (!row) throw new HttpError(404, 'Vault не найден', 'vault_not_found');
  if (ROLE_WEIGHT[row.role] < ROLE_WEIGHT[minRole]) {
    throw new HttpError(403, 'Недостаточно прав для этого действия', 'forbidden');
  }
  return row;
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
  await query(
    `insert into audit_log (workspace_id, actor_id, action, entity, meta, ip, ua)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [
      workspaceId,
      actorId,
      action,
      entity,
      JSON.stringify(meta),
      request.ip,
      request.headers['user-agent'] ?? null,
    ],
  ).catch((error) => {
    request.log.warn({ err: error }, 'audit log write failed');
  });
}
