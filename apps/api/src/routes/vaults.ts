import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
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
  commitInfo,
  createLocalRepo,
  currentBranch,
  diffCommit,
  logRepo,
  logRepoWithFiles,
  lsRemote,
  normalizeRepoUrl,
  pullRepo,
  statusRepo,
} from '../git.js';
import { indexVault, noteTypesForVault, titlesForVault } from '../indexer.js';
import { readFolderToc, writeFolderToc } from '../folderToc.js';
import { mimeFor, readTree, resolveInside, walkFiles } from '../files.js';
import { tokenUsername, vaultDir } from '../storage.js';
import { withVaultLock } from '../locks.js';
import { publishCommit } from '../publish.js';
import { enqueuePush } from '../jobs.js';
import {
  generateSshIdentity,
  keysPageUrl,
  materializeSshKey,
  sshInstructions,
} from '../ssh.js';

export type VaultView = {
  id: string;
  workspaceId: string;
  name: string;
  repoUrl: string | null;
  provider: string;
  defaultBranch: string;
  syncState: string;
  accessMode: 'workspace' | 'restricted';
  departmentId: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  notesCount: number;
};

const VAULT_SELECT = `
  select v.id, v.workspace_id as "workspaceId", v.name, v.repo_url as "repoUrl", v.provider,
         v.default_branch as "defaultBranch", v.sync_state as "syncState",
         v.access_mode as "accessMode", v.department_id as "departmentId",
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
  const segments = clean.split('/');
  const base = segments[segments.length - 1] || 'vault';
  return base.replace(/\.git$/i, '').replace(/[^\w.-]+/g, '-').slice(0, 80) || 'vault';
}

function sshHostFromUrl(repoUrl: string | null): string | null {
  if (!repoUrl) return null;
  try {
    return normalizeRepoUrl(repoUrl).host;
  } catch {
    return null;
  }
}

export default async function vaultRoutes(app: FastifyInstance): Promise<void> {
  app.get('/vaults', async (request) => {
    const user = await requireUser(request);
    const spaces = await workspacesFor(user.id);
    if (!spaces.length) return { vaults: [] };

    const requested = String((request.query as { workspaceId?: string }).workspaceId ?? '').trim();
    const ids = requested
      ? spaces.some((space) => space.id === requested)
        ? [requested]
        : []
      : spaces.map((space) => space.id);
    if (ids.length === 0) return { vaults: [] };

    const result = await query<VaultView>(
      `${VAULT_SELECT}
        join memberships m on m.workspace_id = v.workspace_id
        left join vault_members vm on vm.vault_id = v.id and vm.user_id = $2
        left join department_members dm
          on dm.department_id = v.department_id and dm.user_id = $2
        where v.workspace_id = any($1::uuid[])
          and m.user_id = $2
          and v.sync_state <> 'awaiting_key'
          and (
            m.role in ('owner', 'admin')
            or v.access_mode = 'workspace'
            or vm.user_id is not null
            or dm.user_id is not null
          )
        order by v.created_at asc`,
      [ids, user.id],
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

    const location = normalizeRepoUrl(body.repoUrl ?? '');
    const { url, provider, transport } = location;
    const duplicate = await one<{ id: string }>(
      `select id from vaults
        where workspace_id = $1 and repo_url = $2 and sync_state <> 'awaiting_key'`,
      [workspaceId, url],
    );
    if (duplicate) {
      throw new HttpError(409, 'Этот репозиторий уже подключён', 'repo_exists');
    }

    // An abandoned SSH setup must not block reconnecting the same URL.
    await query(
      `delete from vaults
        where workspace_id = $1 and repo_url = $2 and sync_state = 'awaiting_key'`,
      [workspaceId, url],
    );

    const name = body.name?.trim() || repoNameFromUrl(url);

    // SSH cannot be validated without a key the host already trusts:
    // generate a deploy key, park the vault and wait for the user to add it.
    if (transport === 'ssh') {
      const identity = await generateSshIdentity(vaultId);
      await query(
        `insert into vaults
           (id, workspace_id, name, repo_url, provider, default_branch, sync_state,
            ssh_public_key, ssh_private_enc, ssh_fingerprint)
         values ($1, $2, $3, $4, $5, 'main', 'awaiting_key', $6, $7, $8)`,
        [
          vaultId,
          workspaceId,
          name,
          url,
          provider,
          identity.publicKey,
          encryptSecret(identity.privateKey),
          identity.fingerprint,
        ],
      );
      await logAudit(
        request,
        user.id,
        'vault.ssh_pending',
        'vault',
        { repoUrl: url, provider },
        workspaceId,
      );

      return reply.status(201).send({
        vault: await vaultView(vaultId),
        notes: 0,
        files: 0,
        needsKey: true,
        ssh: {
          publicKey: identity.publicKey,
          fingerprint: identity.fingerprint,
          provider,
          host: location.host,
          user: location.sshUser ?? 'git',
          port: location.sshPort ?? 22,
          keysUrl: keysPageUrl(provider, location.host),
          instructions: sshInstructions(provider, location.host),
        },
      });
    }

    const token = body.token?.trim() || null;
    const username = tokenUsername(provider);

    // Validates access and detects the default branch before we create anything.
    const remote = await lsRemote(url, token, username);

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

  app.get('/vaults/:vaultId/ssh-key', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'viewer');

    if (!access.sshPublicKey) {
      throw new HttpError(404, 'Для этого vault не настроен SSH-ключ', 'no_ssh_key');
    }
    const host = sshHostFromUrl(access.repoUrl);

    return {
      ssh: {
        publicKey: access.sshPublicKey,
        fingerprint: access.sshFingerprint ?? '',
        provider: access.provider,
        host,
        user: 'git',
        port: 22,
        keysUrl: keysPageUrl(access.provider, host),
        instructions: sshInstructions(access.provider, host),
      },
    };
  });

  app.post('/vaults/:vaultId/connect', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'editor');

    if (!access.repoUrl) {
      throw new HttpError(400, 'Локальному vault подключение не требуется', 'not_remote');
    }
    if (access.syncState === 'ok') {
      throw new HttpError(409, 'Vault уже подключён', 'already_connected');
    }

    const privateKey = decryptSecret(access.sshPrivateEnc);
    if (!privateKey) {
      throw new HttpError(409, 'Для этого vault не сохранён SSH-ключ', 'no_ssh_key');
    }

    const dir = vaultDir(vaultId);
    const key = await materializeSshKey(vaultId, privateKey);

    try {
      const remote = await lsRemote(access.repoUrl, null, undefined, key.path);
      await query(
        `update vaults set sync_state = 'cloning', default_branch = $2 where id = $1`,
        [vaultId, remote.branch],
      );

      await cloneRepo(access.repoUrl, dir, null, undefined, key.path);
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
        { repoUrl: access.repoUrl, transport: 'ssh', notes: counts.notes },
        access.workspaceId,
      );

      return {
        vault: await vaultView(vaultId),
        notes: counts.notes,
        files: counts.files,
      };
    } catch (error) {
      // A failed key check must not strand the vault: keep it retryable unless
      // a clone actually landed on disk.
      const cloned = await fs
        .stat(path.join(dir, '.git'))
        .then(() => true)
        .catch(() => false);
      await query(`update vaults set sync_state = $2 where id = $1`, [
        vaultId,
        cloned ? 'error' : 'awaiting_key',
      ]).catch(() => undefined);
      throw error;
    } finally {
      await key.cleanup();
    }
  });

  app.delete('/vaults/:vaultId', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'editor');

    const cloned = await fs
      .stat(path.join(vaultDir(vaultId), '.git'))
      .then(() => true)
      .catch(() => false);

    if (cloned || (access.syncState !== 'awaiting_key' && access.syncState !== 'error')) {
      throw new HttpError(409, 'Можно отменить только ещё не подключённый vault', 'not_pending');
    }

    await query('delete from vaults where id = $1', [vaultId]);
    await fs.rm(vaultDir(vaultId), { recursive: true, force: true }).catch(() => undefined);
    await logAudit(
      request,
      user.id,
      'vault.delete_pending',
      'vault',
      { repoUrl: access.repoUrl },
      access.workspaceId,
    );

    return { ok: true };
  });

  app.post('/vaults/:vaultId/sync', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'editor');

    if (access.syncState === 'awaiting_key') {
      throw new HttpError(
        409,
        'Сначала добавьте SSH-ключ в репозиторий и нажмите «Проверить доступ»',
        'awaiting_key',
      );
    }

    const dir = vaultDir(vaultId);
    const privateKey = decryptSecret(access.sshPrivateEnc);

    return withVaultLock(vaultId, async () => {
      let pull: { ok: boolean; conflict: boolean; message?: string } | null = null;
      const key = privateKey ? await materializeSshKey(vaultId, privateKey) : null;

      try {
        if (access.repoUrl) {
          const token = decryptSecret(access.tokenEnc);
          pull = await pullRepo(dir, token, tokenUsername(access.provider), key?.path);
        }

        const counts = await indexVault(vaultId, dir);
        let syncState = pull && !pull.ok ? (pull.conflict ? 'conflict' : 'error') : 'ok';
        if (syncState === 'ok' && access.repoUrl) {
          await enqueuePush(vaultId);
          syncState = 'pending';
        }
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
      } finally {
        if (key) await key.cleanup();
      }
    });
  });


function resolveHealthTarget(
  target: string,
  byPath: Map<string, string>,
  byBasename: Map<string, string>,
): string | null {
  const clean = target.replace(/\\/g, '/').replace(/^\.\//, '').trim();
  if (!clean) return null;
  const candidates = [clean, /\.md$/i.test(clean) ? clean : `${clean}.md`];
  for (const candidate of candidates) {
    const exact = byPath.get(candidate) ?? byPath.get(candidate.toLowerCase());
    if (exact) return exact;
  }
  if (!clean.includes('/')) {
    const base = clean.replace(/\.md$/i, '').toLowerCase();
    return byBasename.get(base) ?? null;
  }
  const lower = `/${clean.replace(/\.md$/i, '').toLowerCase()}`;
  for (const [key, value] of byPath) {
    if (key.replace(/\.md$/i, '').toLowerCase().endsWith(lower)) return value;
  }
  return null;
}

function markdownFileLinks(body: string): { target: string; image: boolean }[] {
  const links: { target: string; image: boolean }[] = [];
  let inCode = false;
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const matcher = /(!?)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let match: RegExpExecArray | null;
    while ((match = matcher.exec(line)) !== null) {
      const target = match[2]?.split('#')[0]?.split('?')[0]?.trim();
      if (target) links.push({ target, image: match[1] === '!' });
    }
  }
  return links;
}

function routeLinkTargets(body: string): { target: string; label?: string }[] {
  const links: { target: string; label?: string }[] = [];
  let inCode = false;
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const wiki = /\[\[([^[\]|#]+)(?:#[^[\]|]*)?(?:\|([^\[\]]*))?\]\]/g;
    let match: RegExpExecArray | null;
    while ((match = wiki.exec(line)) !== null) {
      const target = match[1]?.trim();
      if (target) links.push({ target, label: match[2]?.trim() });
    }
    const markdown = /\[([^\]]+)\]\(([^)\s]+\.md)(?:#[^)]*)?\)/gi;
    while ((match = markdown.exec(line)) !== null) {
      const target = match[2]?.trim();
      if (target) links.push({ target, label: match[1]?.trim() });
    }
  }
  return links;
}

  app.get('/vaults/:vaultId/pages', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');

    const result = await query<{
      path: string;
      title: string;
      updatedAt: string;
      words: number;
      type: string | null;
    }>(
      `select path, title, updated_at as "updatedAt",
              frontmatter->>'type' as type,
              greatest(1, cardinality(regexp_split_to_array(trim(body), '\\s+')))::int as words
         from notes
        where vault_id = $1
        order by updated_at desc, path asc`,
      [vaultId],
    );
    return { pages: result.rows };
  });

  app.get('/vaults/:vaultId/health', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');

    const [notesResult, linksResult] = await Promise.all([
      query<{ path: string; title: string; body: string; type: string | null }>(
        "select path, title, body, frontmatter->>'type' as type from notes where vault_id = $1 order by path asc",
        [vaultId],
      ),
      query<{ srcPath: string; targetPath: string }>(
        `select l.src_path as "srcPath", l.target_path as "targetPath"
           from links l
           join notes n on n.vault_id = l.vault_id and n.path = l.src_path
          where l.vault_id = $1`,
        [vaultId],
      ),
    ]);

    const byPath = new Map<string, string>();
    const basenameOwners = new Map<string, string[]>();
    for (const note of notesResult.rows) {
      byPath.set(note.path, note.path);
      byPath.set(note.path.toLowerCase(), note.path);
      const base = path.posix.basename(note.path).replace(/\.md$/i, '').toLowerCase();
      const owners = basenameOwners.get(base) ?? [];
      owners.push(note.path);
      basenameOwners.set(base, owners);
    }
    const byBasename = new Map<string, string>();
    for (const [base, owners] of basenameOwners) {
      if (owners.length === 1) byBasename.set(base, owners[0]);
    }

    const incoming = new Map<string, Set<string>>();
    const broken = new Map<string, Set<string>>();
    for (const link of linksResult.rows) {
      const resolved = resolveHealthTarget(link.targetPath, byPath, byBasename);
      if (!resolved) {
        const sources = broken.get(link.targetPath) ?? new Set<string>();
        sources.add(link.srcPath);
        broken.set(link.targetPath, sources);
        continue;
      }
      if (resolved === link.srcPath) continue;
      const sources = incoming.get(resolved) ?? new Set<string>();
      sources.add(link.srcPath);
      incoming.set(resolved, sources);
    }

    const diskFiles = new Set(await walkFiles(vaultDir(vaultId)));
    const notePaths = new Set(notesResult.rows.map((note) => note.path));
    const missingFiles = new Map<string, { target: string; kind: 'attachment' | 'note'; sources: Set<string> }>();
    for (const note of notesResult.rows) {
      for (const link of markdownFileLinks(note.body)) {
        if (/^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(link.target)) continue;
        let decoded = link.target;
        try {
          decoded = decodeURIComponent(link.target);
        } catch {
          // Keep the raw target when it is not valid percent-encoding.
        }
        const resolved = path.posix.normalize(
          path.posix.join(path.posix.dirname(note.path), decoded),
        ).replace(/^\.\//, '');
        const exists = /\.md$/i.test(resolved)
          ? notePaths.has(resolved)
          : diskFiles.has(resolved);
        if (exists) continue;
        const kind: 'attachment' | 'note' = /\.md$/i.test(resolved) ? 'note' : 'attachment';
        const entry = missingFiles.get(resolved) ?? {
          target: resolved,
          kind,
          sources: new Set<string>(),
        };
        entry.sources.add(note.path);
        missingFiles.set(resolved, entry);
      }
    }

    const instructionIssues: {
      path: string;
      title: string;
      issues: string[];
    }[] = [];
    for (const note of notesResult.rows) {
      if (note.type !== 'instruction' && note.type !== 'route') continue;
      const links = routeLinkTargets(note.body);
      const resolved = links
        .map((link) => resolveHealthTarget(link.target, byPath, byBasename))
        .filter((value): value is string => Boolean(value));
      const issues: string[] = [];
      if (links.length === 0) issues.push('Нет шагов');
      else if (links.length === 1) issues.push('Только один шаг');
      if (new Set(resolved).size !== resolved.length) issues.push('Повторяющиеся шаги');
      if (resolved.some((target) => target === note.path)) issues.push('Ссылается на себя');
      const missingSteps = links.length - resolved.length;
      if (missingSteps > 0) issues.push(`Битых шагов: ${missingSteps}`);
      if (issues.length > 0) {
        instructionIssues.push({ path: note.path, title: note.title, issues });
      }
    }

    const orphans = notesResult.rows
      .filter((note) => (incoming.get(note.path)?.size ?? 0) === 0)
      .map((note) => ({ path: note.path, title: note.title }));

    const brokenLinks = [...broken.entries()]
      .map(([target, sources]) => ({ target, sources: [...sources].sort() }))
      .sort((left, right) => right.sources.length - left.sources.length || left.target.localeCompare(right.target, 'ru'));

    return {
      notes: notesResult.rows.length,
      brokenLinks,
      missingFiles: [...missingFiles.values()].map((item) => ({
        target: item.target,
        kind: item.kind,
        sources: [...item.sources].sort(),
      })),
      instructionIssues,
      orphans,
      counts: {
        broken: brokenLinks.length,
        missingFiles: missingFiles.size,
        instructionIssues: instructionIssues.length,
        orphans: orphans.length,
        notes: notesResult.rows.length,
      },
    };
  });

  app.get('/vaults/:vaultId/activity', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');
    const limit = Math.min(Number((request.query as { limit?: string }).limit ?? 30), 100);
    return {
      commits: await logRepoWithFiles(vaultDir(vaultId), Number.isFinite(limit) ? limit : 30),
    };
  });

  app.get('/vaults/:vaultId/folder-toc', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const { path: folderPath = '' } = request.query as { path?: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');
    return { folderToc: await readFolderToc(vaultId, vaultDir(vaultId), folderPath) };
  });

  app.patch('/vaults/:vaultId/folder-toc', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'editor');
    const body = parseInput(
      z.object({
        path: z.string().trim().max(1000).default(''),
        title: z.string().trim().max(200).optional(),
        description: z.string().max(4000).optional(),
        sort: z.enum(['manual', 'name', 'updated']).optional(),
        includeSubfolders: z.boolean().optional(),
        showDescriptions: z.boolean().optional(),
        order: z.array(z.string().max(1000)).max(5000).optional(),
        hidden: z.array(z.string().max(1000)).max(5000).optional(),
      }),
      request.body,
    );

    return withVaultLock(vaultId, async () => {
      const folderToc = await writeFolderToc(vaultId, vaultDir(vaultId), { ...body, path: body.path ?? '' });
      const { commit, push, syncState } = await publishCommit({
        vaultId,
        dir: vaultDir(vaultId),
        access,
        message: `folder: ${folderToc.title}`,
        author: { name: user.name, email: user.email },
        trailers: [`Folder-Toc=${folderToc.path || '/'}`],
      });
      await logAudit(
        request,
        user.id,
        'folder.toc',
        'folder',
        { path: folderToc.path || '/', commit: commit.short },
        access.workspaceId,
      );
      return { folderToc, commit, push, syncState };
    });
  });

  app.get('/vaults/:vaultId/instructions', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');

    const [notesResult, routesResult] = await Promise.all([
      query<{ path: string; title: string }>(
        'select path, title from notes where vault_id = $1',
        [vaultId],
      ),
      query<{ path: string; title: string; body: string; description: string | null }>(
        `select path, title, body, frontmatter->>'description' as description
           from notes
          where vault_id = $1 and frontmatter->>'type' in ('route', 'instruction')
          order by title asc, path asc`,
        [vaultId],
      ),
    ]);

    const byPath = new Map<string, string>();
    const titleByPath = new Map<string, string>();
    const basenameOwners = new Map<string, string[]>();
    for (const note of notesResult.rows) {
      byPath.set(note.path, note.path);
      byPath.set(note.path.toLowerCase(), note.path);
      titleByPath.set(note.path, note.title);
      const base = path.posix.basename(note.path).replace(/\.md$/i, '').toLowerCase();
      const owners = basenameOwners.get(base) ?? [];
      owners.push(note.path);
      basenameOwners.set(base, owners);
    }
    const byBasename = new Map<string, string>();
    for (const [base, owners] of basenameOwners) {
      if (owners.length === 1) byBasename.set(base, owners[0]);
    }

    return {
      instructions: routesResult.rows.map((route) => {
        const seen = new Set<string>();
        const steps: { path: string; title: string; label: string | null }[] = [];
        const missing: { target: string; label: string | null }[] = [];
        for (const link of routeLinkTargets(route.body)) {
          const resolved = resolveHealthTarget(link.target, byPath, byBasename);
          if (!resolved) {
            missing.push({ target: link.target, label: link.label ?? null });
            continue;
          }
          if (seen.has(resolved) || resolved === route.path) continue;
          seen.add(resolved);
          steps.push({
            path: resolved,
            title: titleByPath.get(resolved) ?? resolved,
            label: link.label ?? null,
          });
        }
        return {
          path: route.path,
          title: route.title,
          description: route.description,
          steps,
          missing,
        };
      }),
    };
  });

  app.get('/vaults/:vaultId/tree', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');

    const dir = vaultDir(vaultId);
    const [titles, noteTypes] = await Promise.all([
      titlesForVault(vaultId),
      noteTypesForVault(vaultId),
    ]);
    return { tree: await readTree(dir, titles, noteTypes) };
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

    const mime = mimeFor(absolute);
    const inlineSafe = /^(image\/(png|jpeg|gif|webp|avif)|application\/pdf|video\/|audio\/|text\/plain)/.test(
      mime,
    );
    if (!inlineSafe) {
      reply.header('content-disposition', 'attachment');
    }
    reply.header('cache-control', 'private, max-age=120');
    reply.header('x-content-type-options', 'nosniff');
    reply.header('content-security-policy', "default-src 'none'; sandbox");
    return reply.type(mime).send(createReadStream(absolute));
  });

  app.get('/vaults/:vaultId/commits', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');

    const limit = Math.min(200, Math.max(1, Number((request.query as { limit?: string }).limit ?? 30)));
    return {
      commits: await logRepoWithFiles(vaultDir(vaultId), Number.isFinite(limit) ? limit : 30),
    };
  });

  app.get('/vaults/:vaultId/commits/:sha', async (request) => {
    const user = await requireUser(request);
    const { vaultId, sha } = request.params as { vaultId: string; sha: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');

    if (!/^[0-9a-f]{7,40}$/i.test(sha)) {
      throw new HttpError(400, 'Некорректный хеш коммита', 'bad_commit_sha');
    }

    const notePath = (request.query as { path?: string }).path;
    if (notePath) resolveInside(vaultDir(vaultId), notePath);

    const dir = vaultDir(vaultId);
    const commit = await commitInfo(dir, sha);
    if (!commit) throw new HttpError(404, 'Коммит не найден', 'commit_not_found');

    return { commit, patch: await diffCommit(dir, sha, notePath) };
  });
}
