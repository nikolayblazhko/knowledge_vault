import type { FastifyInstance } from 'fastify';
import fs from 'node:fs/promises';
import { z } from 'zod';
import { query } from '../db.js';
import { decryptSecret } from '../crypto.js';
import { HttpError, parseInput } from '../http.js';
import { logAudit, requireUser, requireVaultAccess, type SessionUser, type VaultAccess } from '../auth.js';
import { commitAll, fileAtCommit, logRepo, pushRepo } from '../git.js';
import { indexNote, noteByPath, writeNote } from '../indexer.js';
import { readFileInside, resolveInside } from '../files.js';
import { tokenUsername, vaultDir } from '../storage.js';
import { materializeSshKey } from '../ssh.js';

const saveSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  body: z.string().max(4_000_000),
  etag: z.string().trim().max(100).optional(),
});

const createSchema = z.object({
  title: z.string().trim().min(1, 'Укажите название').max(120),
  path: z.string().trim().min(1).max(1000).optional(),
});

const restoreSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  sha: z.string().trim().regex(/^[0-9a-f]{7,40}$/i, 'Некорректный хеш коммита'),
});

const locks = new Map<string, Promise<unknown>>();

async function withVaultLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(fn);
  locks.set(key, next);
  try {
    return await next;
  } finally {
    if (locks.get(key) === next) locks.delete(key);
  }
}

type NoteRow = {
  id: string;
  path: string;
  title: string;
  body: string;
  frontmatter: Record<string, unknown>;
  blobSha: string;
  updatedAt: string;
};

type NoteDto = NoteRow & { content: string };

async function toDto(vaultId: string, row: NoteRow): Promise<NoteDto> {
  const content = await readFileInside(vaultDir(vaultId), row.path);
  return { ...row, content };
}

type RequestLike = Parameters<typeof logAudit>[0];

async function commitAfterWrite(
  request: RequestLike,
  vaultId: string,
  access: VaultAccess,
  user: SessionUser,
  notePath: string,
  options: {
    message?: string;
    auditAction?: string;
    auditMeta?: Record<string, unknown>;
  } = {},
): Promise<{
  note: NoteDto;
  commit: { sha: string; short: string; empty: boolean };
  push: { ok: boolean; error?: string } | null;
  syncState: string;
}> {
  const dir = vaultDir(vaultId);
  const parsed = await indexNote(vaultId, dir, notePath);
  const current = await noteByPath(vaultId, notePath);
  if (!current) throw new HttpError(500, 'Заметка не найдена после записи', 'internal');

  const commit = await commitAll(dir, {
    message: options.message ?? `note: ${parsed.title}`,
    author: { name: user.name, email: user.email },
    trailers: [`Note-Id=${current.id}`, `Edited-By=${user.email}`],
  });

  let push: { ok: boolean; error?: string } | null = null;
  if (access.repoUrl) {
    const token = decryptSecret(access.tokenEnc);
    const privateKey = decryptSecret(access.sshPrivateEnc);
    const key = privateKey ? await materializeSshKey(vaultId, privateKey) : null;
    try {
      push = await pushRepo(dir, token, tokenUsername(access.provider), key?.path);
    } finally {
      if (key) await key.cleanup();
    }
    request.log.info({ vaultId, push: push.ok, sha: commit.short }, 'vault push');
  }

  const syncState = push && !push.ok ? 'unpushed' : 'ok';
  await query('update vaults set sync_state = $2, last_synced_at = now() where id = $1', [
    vaultId,
    syncState,
  ]);

  const updated = await noteByPath(vaultId, notePath);
  if (!updated) throw new HttpError(500, 'Заметка не найдена после коммита', 'internal');

  await logAudit(
    request,
    user.id,
    options.auditAction ?? 'note.save',
    'note',
    { path: notePath, commit: commit.short, ...(options.auditMeta ?? {}) },
    access.workspaceId,
  );

  return { note: await toDto(vaultId, updated), commit, push, syncState };
}

function slugToPath(title: string): string {
  const base = title
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120);
  return `${base || 'Заметка'}.md`;
}

export default async function noteRoutes(app: FastifyInstance): Promise<void> {
  app.get('/vaults/:vaultId/note', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');

    const notePath = String((request.query as { path?: string }).path ?? '').trim();
    if (!notePath) throw new HttpError(400, 'Путь не указан', 'path_required');
    if (!/\.md$/i.test(notePath)) {
      throw new HttpError(400, 'Редактировать можно только markdown-файлы', 'not_markdown');
    }

    const row = await noteByPath(vaultId, notePath);
    if (!row) throw new HttpError(404, 'Заметка не найдена', 'not_found');

    return { note: await toDto(vaultId, row) };
  });

  app.put('/vaults/:vaultId/note', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const body = parseInput(saveSchema, request.body);

    if (!/\.md$/i.test(body.path)) {
      throw new HttpError(400, 'Редактировать можно только markdown-файлы', 'not_markdown');
    }
    const access = await requireVaultAccess(user.id, vaultId, 'editor');
    const dir = vaultDir(vaultId);

    return withVaultLock(vaultId, async () => {
      const current = await noteByPath(vaultId, body.path);
      if (!current) throw new HttpError(404, 'Заметка не найдена', 'not_found');

      if (body.etag && body.etag !== current.blobSha) {
        throw new HttpError(
          409,
          'Заметка изменилась в другом месте. Обновите её, чтобы не потерять правки.',
          'etag_mismatch',
          { current: await toDto(vaultId, current) },
        );
      }

      await writeNote(dir, body.path, body.body);
      return commitAfterWrite(request, vaultId, access, user, body.path);
    });
  });

  app.post('/vaults/:vaultId/note', async (request, reply) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const body = parseInput(createSchema, request.body);
    const access = await requireVaultAccess(user.id, vaultId, 'editor');
    const dir = vaultDir(vaultId);

    return withVaultLock(vaultId, async () => {
      let notePath = body.path?.trim() || slugToPath(body.title);
      if (!/\.md$/i.test(notePath)) notePath = `${notePath}.md`;

      let counter = 2;
      while (true) {
        const absolute = resolveInside(dir, notePath);
        const exists = await fs
          .stat(absolute)
          .then(() => true)
          .catch(() => false);
        if (!exists) break;
        notePath = `${notePath.replace(/\.md$/i, '')} ${counter}.md`;
        counter += 1;
        if (counter > 50) throw new HttpError(409, 'Не удалось подобрать имя файла', 'path_exists');
      }

      await writeNote(dir, notePath, `# ${body.title}\n\n`);
      const result = await commitAfterWrite(request, vaultId, access, user, notePath);
      return reply.status(201).send(result);
    });
  });

  app.get('/vaults/:vaultId/note/history', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');

    const notePath = String((request.query as { path?: string }).path ?? '').trim();
    if (!notePath) throw new HttpError(400, 'Путь не указан', 'path_required');
    if (!/\.md$/i.test(notePath)) {
      throw new HttpError(400, 'История доступна только для markdown-файлов', 'not_markdown');
    }

    return { commits: await logRepo(vaultDir(vaultId), 50, notePath) };
  });

  app.post('/vaults/:vaultId/note/restore', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const body = parseInput(restoreSchema, request.body);

    if (!/\.md$/i.test(body.path)) {
      throw new HttpError(400, 'Восстанавливать можно только markdown-файлы', 'not_markdown');
    }

    const access = await requireVaultAccess(user.id, vaultId, 'editor');
    const dir = vaultDir(vaultId);

    return withVaultLock(vaultId, async () => {
      const content = await fileAtCommit(dir, body.sha, body.path);
      if (content === null) {
        throw new HttpError(404, 'В этой версии нет такого файла', 'version_not_found');
      }

      await writeNote(dir, body.path, content);
      return commitAfterWrite(request, vaultId, access, user, body.path, {
        message: `restore: ${body.path} @ ${body.sha.slice(0, 7)}`,
        auditAction: 'note.restore',
        auditMeta: { from: body.sha },
      });
    });
  });
}
