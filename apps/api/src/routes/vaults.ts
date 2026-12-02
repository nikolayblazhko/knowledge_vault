import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { one, query } from '../db.js';
import { decryptSecret, encryptSecret } from '../crypto.js';
import { HttpError, parseInput } from '../http.js';
import {
  logAudit,
  requireUser,
  requireVaultAccess,
  requireWorkspaceRole,
  workspacesFor,
} from '../auth.js';
import {
  cloneRepo,
  createLocalRepo,
  currentBranch,
  logRepo,
  lsRemote,
  normalizeRepoUrl,
  pullRepo,
  statusRepo,
} from '../git.js';
import { indexVault, titlesForVault } from '../indexer.js';
import { mimeFor, readTree, resolveInside } from '../files.js';
import { tokenUsername, vaultDir } from '../storage.js';

export type VaultView = {
  id: string;
  name: string;
  repoUrl: string | null;
  provider: string;
  defaultBranch: string;
  syncState: string;
  lastSyncedAt: string | null;
  createdAt: string;
  notesCount: number;
};

const VAULT_SELECT = `
  select v.id, v.name, v.repo_url as "repoUrl", v.provider,
         v.default_branch as "defaultBranch", v.sync_state as "syncState",
         v.last_synced_at as "lastSyncedAt", v.created_at as "createdAt",
         (select count(*)::int from notes n where n.vault_id = v.id) as "notesCount"
    from vaults v`;

async function vaultView(vaultId: string): Promise<VaultView | null> {
  const result = await query<VaultView>(`${VAULT_SELECT} where v.id = $1`, [vaultId]);
  return result.rows[0] ?? null;
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  repoUrl: z.string().trim().min(1).max(600).optional(),
  token: z.string().trim().max(600).optional(),
  create: z.boolean().optional(),
  workspaceId: z.string().uuid().optional(),
});

function repoNameFromUrl(url: string): string {
  const clean = url.replace(/\/+$/, '');
  const base = clean.split('/').pop() ?? 'vault';
  return base.replace(/\.git$/i, '').replace(/[^\w.-]+/g, '-').slice(0, 80) || 'vault';
}

export default async function vaultRoutes(app: FastifyInstance): Promise<void> {
  app.get('/vaults', async (request) => {
    const user = await requireUser(request);
    const spaces = await workspacesFor(user.id);
    if (!spaces.length) return { vaults: [] };

    const result = await query<VaultView>(
      `${VAULT_SELECT} where v.workspace_id = any($1::uuid[]) order by v.created_at asc`,
      [spaces.map((space) => space.id)],
    );
    return { vaults: result.rows };
  });

  app.post('/vaults', async (request, reply) => {
    const user = await requireUser(request);
    const body = parseInput(createSchema, request.body);

    const spaces = await workspacesFor(user.id);
    const workspaceId = body.workspaceId ?? spaces[0]?.id;
    if (!workspaceId) {
      throw new HttpError(400, 'Нет доступного пространства', 'no_workspace');
    }
    await requireWorkspaceRole(user.id, workspaceId, 'editor');

    const wantsLocal = body.create === true || !body.repoUrl;
    const vaultId = crypto.randomUUID();
    const dir = vaultDir(vaultId);

    if (wantsLocal) {
      const name = body.name?.trim() || 'Мой vault';
      await query(
        `insert into vaults (id, workspace_id, name, repo_url, provider, default_branch, sync_state)
         values ($1, $2, $3, null, 'local', 'main', 'ok')`,
        [vaultId, workspaceId, name],
      );

      try {
        await createLocalRepo(dir, name);
        const counts = await indexVault(vaultId, dir);
        await query('update vaults set last_synced_at = now() where id = $1', [vaultId]);
        await logAudit(request, user.id, 'vault.create', 'vault', { name, kind: 'local' }, workspaceId);
        return reply.status(201).send({
          vault: await vaultView(vaultId),
          notes: counts.notes,
          files: counts.files,
        });
      } catch (error) {
        await query('delete from vaults where id = $1', [vaultId]).catch(() => undefined);
        await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
        throw error;
      }
    }

    const { url, provider } = normalizeRepoUrl(body.repoUrl ?? '');
    const duplicate = await one<{ id: string }>(
      'select id from vaults where workspace_id = $1 and repo_url = $2',
      [workspaceId, url],
    );
    if (duplicate) {
      throw new HttpError(409, 'Этот репозиторий уже подключён', 'repo_exists');
    }

    const token = body.token?.trim() || null;
    const username = tokenUsername(provider);

    // Validates access and detects the default branch before we create anything.
    const remote = await lsRemote(url, token, username);

    const name = body.name?.trim() || repoNameFromUrl(url);
    await query(
      `insert into vaults (id, workspace_id, name, repo_url, provider, default_branch, token_enc, sync_state)
       values ($1, $2, $3, $4, $5, $6, $7, 'cloning')`,
      [
        vaultId,
        workspaceId,
        name,
        url,
        provider,
        remote.branch,
        token ? encryptSecret(token) : null,
      ],
    );

    try {
      await cloneRepo(url, dir, token, username);
      const branch = await currentBranch(dir);
      const counts = await indexVault(vaultId, dir);
      await query(
        `update vaults set default_branch = $2, sync_state = 'ok', last_synced_at = now()
          where id = $1`,
        [vaultId, branch],
      );
      await logAudit(
        request,
        user.id,
        'vault.connect',
        'vault',
        { repoUrl: url, provider, notes: counts.notes },
        workspaceId,
      );

      return reply.status(201).send({
        vault: await vaultView(vaultId),
        notes: counts.notes,
        files: counts.files,
      });
    } catch (error) {
      await query('delete from vaults where id = $1', [vaultId]).catch(() => undefined);
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  });

  app.get('/vaults/:vaultId', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');

    const vault = await vaultView(vaultId);
    if (!vault) throw new HttpError(404, 'Vault не найден', 'vault_not_found');
    const dir = vaultDir(vaultId);
    const [status, commits] = await Promise.all([
      statusRepo(dir).catch(() => null),
      logRepo(dir, 5).catch(() => []),
    ]);
    return { vault, status, commits };
  });

  app.post('/vaults/:vaultId/sync', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'editor');
    const dir = vaultDir(vaultId);

    let pull: { ok: boolean; conflict: boolean; message?: string } | null = null;
    if (access.repoUrl) {
      const token = decryptSecret(access.tokenEnc);
      pull = await pullRepo(dir, token, tokenUsername(access.provider));
    }

    const counts = await indexVault(vaultId, dir);
    const syncState = pull && !pull.ok ? (pull.conflict ? 'conflict' : 'error') : 'ok';
    await query('update vaults set sync_state = $2, last_synced_at = now() where id = $1', [
      vaultId,
      syncState,
    ]);
    await logAudit(request, user.id, 'vault.sync', 'vault', { syncState }, access.workspaceId);

    return {
      pull,
      notes: counts.notes,
      files: counts.files,
      vault: await vaultView(vaultId),
    };
  });

  app.get('/vaults/:vaultId/tree', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');

    const dir = vaultDir(vaultId);
    const titles = await titlesForVault(vaultId);
    return { tree: await readTree(dir, titles) };
  });

  app.get('/vaults/:vaultId/raw', async (request, reply) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');

    const { path: rawPath } = request.query as { path?: string };
    if (!rawPath) throw new HttpError(400, 'Путь не указан', 'path_required');

    const dir = vaultDir(vaultId);
    const absolute = resolveInside(dir, rawPath);
    const stat = await fs.stat(absolute).catch(() => null);
    if (!stat?.isFile()) throw new HttpError(404, 'Файл не найден', 'not_found');

    reply.header('cache-control', 'private, max-age=120');
    reply.header('x-content-type-options', 'nosniff');
    return reply.type(mimeFor(absolute)).send(createReadStream(absolute));
  });

  app.get('/vaults/:vaultId/commits', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');

    const limit = Math.min(200, Math.max(1, Number((request.query as { limit?: string }).limit ?? 30)));
    return { commits: await logRepo(vaultDir(vaultId), Number.isFinite(limit) ? limit : 30) };
  });
}
