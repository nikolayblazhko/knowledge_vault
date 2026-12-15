import type { FastifyInstance } from 'fastify';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { one, query } from '../db.js';
import { HttpError, parseInput } from '../http.js';
import { logAudit, requireUser, requireVaultAccess, type SessionUser, type VaultAccess } from '../auth.js';
import { publishCommit } from '../publish.js';
import { withVaultLock } from '../locks.js';
import { fileAtCommit, logRepo } from '../git.js';
import { indexNote, indexVault, noteByPath, setPublishFlag, writeNote } from '../indexer.js';
import { readFileInside, resolveInside, walkFiles } from '../files.js';
import { vaultDir } from '../storage.js';
import { normalizeStructurePath } from '../structure.js';
import { getPublicBase } from '../publicBase.js';

const saveSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  body: z.string().max(4_000_000),
  etag: z.string().trim().max(100).optional(),
});

const createSchema = z.object({
  title: z.string().trim().min(1, 'Укажите название').max(120),
  path: z.string().trim().min(1).max(1000).optional(),
  dir: z.string().trim().max(1000).optional(),
  body: z.string().max(4_000_000).optional(),
});

const publishSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  published: z.boolean(),
});

const restoreSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  sha: z.string().trim().regex(/^[0-9a-f]{7,40}$/i, 'Некорректный хеш коммита'),
});

const copySchema = z.object({
  path: z.string().trim().min(1).max(1000),
  targetVaultId: z.string().uuid(),
  targetPath: z.string().trim().min(1).max(1000).optional(),
});

const folderCopySchema = z.object({
  path: z.string().trim().min(1).max(1000),
  targetVaultId: z.string().uuid(),
  targetPath: z.string().trim().min(1).max(1000).optional(),
});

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

  const { commit, push, syncState } = await publishCommit({
    vaultId,
    dir,
    access,
    message: options.message ?? `note: ${parsed.title}`,
    author: { name: user.name, email: user.email },
    trailers: [`Note-Id=${current.id}`, `Edited-By=${user.email}`],
  });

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

function attachmentPaths(content: string): string[] {
  const paths = new Set<string>();
  const pattern = /!?\[[^\]]*\]\(\s*([^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g;
  for (const match of content.matchAll(pattern)) {
    let target = match[1].trim().replace(/^<|>$/g, '');
    if (!target || target.startsWith('#') || target.startsWith('/')) continue;
    if (/^(https?:|mailto:|data:)/i.test(target)) continue;
    target = target.split('#')[0].split('?')[0];
    if (!target || target.startsWith('..') || /\.md$/i.test(target)) continue;
    try {
      paths.add(decodeURIComponent(target));
    } catch {
      paths.add(target);
    }
  }
  return [...paths];
}

async function uniqueCopyPath(dir: string, desired: string): Promise<string> {
  let candidate = desired;
  let counter = 2;
  while (true) {
    const exists = await fs
      .stat(resolveInside(dir, candidate))
      .then(() => true)
      .catch(() => false);
    if (!exists) return candidate;
    candidate = `${desired.replace(/\.md$/i, '')} ${counter}.md`;
    counter += 1;
    if (counter > 100) {
      throw new HttpError(409, 'Не удалось подобрать имя файла', 'path_exists');
    }
  }
}

async function uniqueCopyFolder(dir: string, desired: string): Promise<string> {
  const base = desired.replace(/\/+$/, '');
  let candidate = base;
  let counter = 2;
  while (true) {
    const exists = await fs
      .stat(resolveInside(dir, candidate))
      .then(() => true)
      .catch(() => false);
    if (!exists) return candidate;
    candidate = `${base} ${counter}`;
    counter += 1;
    if (counter > 100) {
      throw new HttpError(409, 'Не удалось подобрать имя папки', 'path_exists');
    }
  }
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

  app.post('/vaults/:vaultId/note/publish', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const body = parseInput(publishSchema, request.body);
    if (!/\.md$/i.test(body.path)) {
      throw new HttpError(400, 'Публиковать можно только markdown-файлы', 'not_markdown');
    }
    const access = await requireVaultAccess(user.id, vaultId, 'editor');
    const dir = vaultDir(vaultId);

    return withVaultLock(vaultId, async () => {
      const current = await noteByPath(vaultId, body.path);
      if (!current) throw new HttpError(404, 'Заметка не найдена', 'not_found');
      const content = await readFileInside(dir, body.path);
      await writeNote(dir, body.path, setPublishFlag(content, body.published));
      return commitAfterWrite(request, vaultId, access, user, body.path, {
        message: `note: ${body.published ? 'publish' : 'unpublish'} ${current.title || body.path}`,
        auditAction: body.published ? 'note.publish' : 'note.unpublish',
        auditMeta: { published: body.published },
      });
    });
  });

  app.post('/vaults/:vaultId/note', async (request, reply) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const body = parseInput(createSchema, request.body);
    const access = await requireVaultAccess(user.id, vaultId, 'editor');
    const dir = vaultDir(vaultId);

    return withVaultLock(vaultId, async () => {
      const targetDir = body.dir ? normalizeStructurePath(body.dir) : '';
      if (targetDir) {
        const absoluteDir = resolveInside(dir, targetDir);
        const isDir = await fs
          .stat(absoluteDir)
          .then((stat) => stat.isDirectory())
          .catch(() => false);
        if (!isDir) throw new HttpError(404, 'Папка не найдена', 'parent_missing');
      }

      let notePath = body.path?.trim() || slugToPath(body.title);
      if (targetDir) notePath = `${targetDir}/${notePath}`;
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

      let content = body.body ?? `# ${body.title}\n\n`;
      const base = await getPublicBase(vaultId);
      const inSelectedFolder =
        targetDir &&
        base?.newNotesMode === 'folder' &&
        base.folderPaths.some(
          (folder) => targetDir === folder || targetDir.startsWith(`${folder}/`),
        );
      if (inSelectedFolder) content = setPublishFlag(content, true);

      await writeNote(dir, notePath, content);
      const result = await commitAfterWrite(request, vaultId, access, user, notePath);
      return reply.status(201).send(result);
    });
  });

  app.post('/vaults/:vaultId/note/copy', async (request, reply) => {
    const user = await requireUser(request);
    const { vaultId: sourceVaultId } = request.params as { vaultId: string };
    const body = parseInput(copySchema, request.body);

    if (!/\.md$/i.test(body.path)) {
      throw new HttpError(400, 'Копировать можно только markdown-файлы', 'not_markdown');
    }
    if (sourceVaultId === body.targetVaultId) {
      throw new HttpError(400, 'Исходный и целевой vault совпадают', 'same_vault');
    }

    const sourceAccess = await requireVaultAccess(user.id, sourceVaultId, 'viewer');
    const targetAccess = await requireVaultAccess(user.id, body.targetVaultId, 'editor');
    const target = await one<{ workspaceKind: string }>(
      `select w.kind as "workspaceKind"
         from vaults v join workspaces w on w.id = v.workspace_id
        where v.id = $1`,
      [body.targetVaultId],
    );
    if (target?.workspaceKind !== 'organization') {
      throw new HttpError(400, 'Копировать можно только в организацию', 'target_not_organization');
    }

    const sourceDir = vaultDir(sourceVaultId);
    const targetDir = vaultDir(body.targetVaultId);
    const sourceNote = await noteByPath(sourceVaultId, body.path);
    if (!sourceNote) throw new HttpError(404, 'Заметка не найдена', 'not_found');
    const content = await readFileInside(sourceDir, sourceNote.path);

    return withVaultLock(body.targetVaultId, async () => {
      const desired = body.targetPath?.trim() || body.path;
      const targetPath = await uniqueCopyPath(
        targetDir,
        /\.md$/i.test(desired) ? desired : `${desired}.md`,
      );

      let copiedAttachments = 0;
      for (const relativePath of attachmentPaths(content)) {
        const sourceFile = resolveInside(sourceDir, relativePath);
        const isFile = await fs
          .stat(sourceFile)
          .then((stat) => stat.isFile())
          .catch(() => false);
        if (!isFile) continue;
        const targetFile = resolveInside(targetDir, relativePath);
        const targetExists = await fs
          .stat(targetFile)
          .then(() => true)
          .catch(() => false);
        if (!targetExists) {
          await fs.mkdir(path.dirname(targetFile), { recursive: true });
          await fs.copyFile(sourceFile, targetFile);
          copiedAttachments += 1;
        }
      }

      await writeNote(targetDir, targetPath, content);
      const result = await commitAfterWrite(request, body.targetVaultId, targetAccess, user, targetPath, {
        message: `copy: ${sourceNote.path} → ${targetPath}`,
        auditAction: 'note.copy',
        auditMeta: {
          sourceVaultId,
          sourcePath: sourceNote.path,
          sourceWorkspaceId: sourceAccess.workspaceId,
          attachments: copiedAttachments,
        },
      });
      return reply.status(201).send({
        ...result,
        copiedAttachments,
        sourcePath: sourceNote.path,
      });
    });
  });

  app.post('/vaults/:vaultId/folder/copy', async (request, reply) => {
    const user = await requireUser(request);
    const { vaultId: sourceVaultId } = request.params as { vaultId: string };
    const body = parseInput(folderCopySchema, request.body);

    if (sourceVaultId === body.targetVaultId) {
      throw new HttpError(400, 'Исходный и целевой vault совпадают', 'same_vault');
    }

    const sourceAccess = await requireVaultAccess(user.id, sourceVaultId, 'viewer');
    const targetAccess = await requireVaultAccess(user.id, body.targetVaultId, 'editor');
    const target = await one<{ workspaceKind: string }>(
      `select w.kind as "workspaceKind"
         from vaults v join workspaces w on w.id = v.workspace_id
        where v.id = $1`,
      [body.targetVaultId],
    );
    if (target?.workspaceKind !== 'organization') {
      throw new HttpError(400, 'Копировать можно только в организацию', 'target_not_organization');
    }

    const sourceDir = vaultDir(sourceVaultId);
    const targetDir = vaultDir(body.targetVaultId);
    const sourceFolder = resolveInside(sourceDir, body.path);
    const sourceStat = await fs.stat(sourceFolder).catch(() => null);
    if (!sourceStat?.isDirectory()) {
      throw new HttpError(404, 'Папка не найдена', 'folder_not_found');
    }

    return withVaultLock(body.targetVaultId, async () => {
      const desired = body.targetPath?.trim() || body.path;
      const targetFolder = await uniqueCopyFolder(targetDir, desired);
      const targetFolderAbs = resolveInside(targetDir, targetFolder);
      await fs.mkdir(path.dirname(targetFolderAbs), { recursive: true });
      await fs.cp(sourceFolder, targetFolderAbs, { recursive: true });

      // Notes may reference attachments outside the copied folder (for example
      // `_attachments/...` at the vault root). Preserve those too.
      let copiedAttachments = 0;
      const markdownFiles = (await walkFiles(sourceFolder)).filter((file) => /\.md$/i.test(file));
      for (const markdownFile of markdownFiles) {
        const content = await readFileInside(sourceFolder, markdownFile);
        for (const relativePath of attachmentPaths(content)) {
          const sourceFile = resolveInside(sourceDir, relativePath);
          const isFile = await fs
            .stat(sourceFile)
            .then((stat) => stat.isFile())
            .catch(() => false);
          if (!isFile) continue;
          const targetFile = resolveInside(targetDir, relativePath);
          const targetExists = await fs
            .stat(targetFile)
            .then(() => true)
            .catch(() => false);
          if (!targetExists) {
            await fs.mkdir(path.dirname(targetFile), { recursive: true });
            await fs.copyFile(sourceFile, targetFile);
            copiedAttachments += 1;
          }
        }
      }

      const copiedFiles = await walkFiles(targetFolderAbs);
      await indexVault(body.targetVaultId, targetDir);

      const { commit, push, syncState } = await publishCommit({
        vaultId: body.targetVaultId,
        dir: targetDir,
        access: targetAccess,
        message: `copy folder: ${body.path} → ${targetFolder}`,
        author: { name: user.name, email: user.email },
      });
      await logAudit(request, user.id, 'note.folder_copy', 'folder', {
        sourceVaultId,
        sourcePath: body.path,
        sourceWorkspaceId: sourceAccess.workspaceId,
        targetPath: targetFolder,
        files: copiedFiles.length,
        attachments: copiedAttachments,
        commit: commit.short,
      }, targetAccess.workspaceId);

      return reply.status(201).send({
        path: targetFolder,
        files: copiedFiles.length,
        attachments: copiedAttachments,
        commit,
        syncState,
        push,
      });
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
