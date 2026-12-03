import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError, parseInput } from '../http.js';
import { logAudit, requireUser, requireVaultAccess } from '../auth.js';
import { indexVault } from '../indexer.js';
import { withVaultLock } from '../locks.js';
import { publishCommit } from '../publish.js';
import { vaultDir } from '../storage.js';
import {
  createFolder,
  deleteEntry,
  moveEntry,
  normalizeStructurePath,
  previewMove,
} from '../structure.js';

const folderSchema = z.object({
  path: z.string().trim().min(1, 'Укажите путь папки').max(1000),
});

const moveSchema = z.object({
  from: z.string().trim().min(1).max(1000),
  to: z.string().trim().min(1).max(1000),
});

export default async function structureRoutes(app: FastifyInstance) {
  app.post('/vaults/:vaultId/folder', async (request, reply) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'editor');
    const body = parseInput(folderSchema, request.body);

    const relativePath = normalizeStructurePath(body.path);
    const dir = vaultDir(vaultId);

    return withVaultLock(vaultId, async () => {
      await createFolder(dir, relativePath);

      const { commit, syncState } = await publishCommit({
        vaultId,
        dir,
        access,
        message: `mkdir: ${relativePath}`,
        author: { name: user.name, email: user.email },
      });

      await indexVault(vaultId, dir);
      await logAudit(
        request,
        user.id,
        'folder.create',
        'folder',
        { path: relativePath, commit: commit.short },
        access.workspaceId,
      );

      return reply.status(201).send({ path: relativePath, commit, syncState });
    });
  });

  app.post('/vaults/:vaultId/path/preview', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'editor');
    const body = parseInput(moveSchema, request.body);
    const from = normalizeStructurePath(body.from);
    const to = normalizeStructurePath(body.to);
    const dir = vaultDir(vaultId);

    return withVaultLock(vaultId, async () => previewMove(dir, from, to));
  });

  app.patch('/vaults/:vaultId/path', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'editor');
    const body = parseInput(moveSchema, request.body);

    const from = normalizeStructurePath(body.from);
    const to = normalizeStructurePath(body.to);
    const dir = vaultDir(vaultId);

    return withVaultLock(vaultId, async () => {
      const result = await moveEntry(dir, from, to);
      const renamed = from.split('/').pop() !== to.split('/').pop();
      const message = `${renamed ? 'rename' : 'move'}: ${from} → ${to}`;

      const { commit, syncState } = await publishCommit({
        vaultId,
        dir,
        access,
        message,
        author: { name: user.name, email: user.email },
      });

      await indexVault(vaultId, dir);
      await logAudit(
        request,
        user.id,
        renamed ? 'path.rename' : 'path.move',
        result.type === 'dir' ? 'folder' : 'note',
        { from, to, moved: result.moved, linksUpdated: result.linksUpdated, commit: commit.short },
        access.workspaceId,
      );

      return {
        from,
        to,
        type: result.type,
        moved: result.moved,
        linksUpdated: result.linksUpdated,
        commit,
        syncState,
      };
    });
  });

  app.delete('/vaults/:vaultId/path', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'editor');

    const rawPath = String((request.query as { path?: string }).path ?? '');
    if (!rawPath.trim()) throw new HttpError(400, 'Путь не указан', 'path_required');
    const relativePath = normalizeStructurePath(rawPath);
    const dir = vaultDir(vaultId);

    return withVaultLock(vaultId, async () => {
      const result = await deleteEntry(dir, relativePath);

      const { commit, syncState } = await publishCommit({
        vaultId,
        dir,
        access,
        message: `delete: ${relativePath}`,
        author: { name: user.name, email: user.email },
      });

      await indexVault(vaultId, dir);
      await logAudit(
        request,
        user.id,
        'path.delete',
        result.type === 'dir' ? 'folder' : 'note',
        { path: relativePath, files: result.files, commit: commit.short },
        access.workspaceId,
      );

      return { path: relativePath, type: result.type, files: result.files, commit, syncState };
    });
  });
}
