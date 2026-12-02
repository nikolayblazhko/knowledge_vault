import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { logAudit, requireUser, requireVaultAccess } from '../auth.js';
import { HttpError } from '../http.js';
import { publishCommit } from '../publish.js';
import { withVaultLock } from '../locks.js';
import { resolveInside } from '../files.js';
import { vaultDir } from '../storage.js';

function sanitizeFileName(original: string): string {
  const base = path.basename(original);
  const normalized = base.normalize('NFKC').replace(/[^\p{L}\p{N}._ -]+/gu, '-');
  const cleaned = normalized
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+/, '');
  const extension = path.extname(cleaned).slice(0, 12);
  const stem = path.basename(cleaned, path.extname(cleaned)).slice(0, 80);
  return `${stem || 'file'}${extension}`;
}

export default async function attachmentRoutes(app: FastifyInstance): Promise<void> {
  app.post('/vaults/:vaultId/attachment', async (request, reply) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'editor');

    let buffer: Buffer;
    let filename = 'file';
    let mimetype = 'application/octet-stream';

    try {
      const file = await request.file();
      if (!file) throw new HttpError(400, 'Файл не приложен', 'file_required');
      filename = file.filename || 'file';
      mimetype = file.mimetype || 'application/octet-stream';
      buffer = await file.toBuffer();
    } catch (error) {
      if (error instanceof HttpError) throw error;
      const statusCode = (error as { statusCode?: number }).statusCode;
      const code = (error as { code?: string }).code;
      if (statusCode === 413 || code === 'FST_REQ_FILE_TOO_LARGE') {
        throw new HttpError(413, 'Файл больше 25 МБ', 'file_too_large');
      }
      throw error;
    }

    if (!buffer.length) {
      throw new HttpError(400, 'Пустой файл', 'empty_file');
    }

    const safeName = sanitizeFileName(filename);
    const month = new Date().toISOString().slice(0, 7);
    const relativePath = `_attachments/${month}/${crypto.randomBytes(4).toString('hex')}-${safeName}`;
    const dir = vaultDir(vaultId);
    const absolute = resolveInside(dir, relativePath);

    return withVaultLock(vaultId, async () => {
      await fs.mkdir(path.dirname(absolute), { recursive: true });
      await fs.writeFile(absolute, buffer);

      const { commit, push, syncState } = await publishCommit({
        vaultId,
        dir,
        access,
        message: `attach: ${relativePath}`,
        author: { name: user.name, email: user.email },
      });

      await logAudit(
        request,
        user.id,
        'attachment.upload',
        'attachment',
        { path: relativePath, size: buffer.length, commit: commit.short },
        access.workspaceId,
      );

      return reply.status(201).send({
        path: relativePath,
        name: safeName,
        size: buffer.length,
        mime: mimetype,
        commit,
        push,
        syncState,
      });
    });
  });
}
