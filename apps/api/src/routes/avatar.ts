import type { FastifyInstance } from 'fastify';
import { HttpError } from '../http.js';
import { logAudit, requireUser } from '../auth.js';
import { one, query } from '../db.js';

const AVATAR_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

type AvatarRow = {
  id: string;
  name: string;
  email: string;
  isSystemAdmin: boolean;
  avatarUpdatedAt: string | null;
};

async function userWithAvatar(userId: string): Promise<AvatarRow> {
  const row = await one<AvatarRow>(
    `select id, name, email, is_system_admin as "isSystemAdmin",
            avatar_updated_at as "avatarUpdatedAt"
       from users
      where id = $1`,
    [userId],
  );
  if (!row) throw new HttpError(404, 'Пользователь не найден', 'user_not_found');
  return row;
}

export default async function avatarRoutes(app: FastifyInstance): Promise<void> {
  app.put('/me/avatar', async (request) => {
    const user = await requireUser(request);

    // The client downscales the picture before uploading, so anything above a
    // couple of megabytes means a raw upload — reject it instead of storing it.
    let buffer: Buffer;
    let mimetype: string;
    try {
      const file = await request.file({ limits: { fileSize: AVATAR_MAX_BYTES, files: 1 } });
      if (!file) throw new HttpError(400, 'Файл не приложен', 'file_required');
      mimetype = file.mimetype;
      buffer = await file.toBuffer();
    } catch (error) {
      if (error instanceof HttpError) throw error;
      const statusCode = (error as { statusCode?: number }).statusCode;
      const code = (error as { code?: string }).code;
      if (statusCode === 413 || code === 'FST_REQ_FILE_TOO_LARGE') {
        throw new HttpError(413, 'Файл больше 2 МБ', 'file_too_large');
      }
      throw error;
    }

    if (!AVATAR_MIMES.has(mimetype)) {
      throw new HttpError(400, 'Поддерживаются JPG, PNG и WebP', 'unsupported_avatar_type');
    }
    if (!buffer.length) {
      throw new HttpError(400, 'Пустой файл', 'empty_file');
    }

    await query(
      `update users
          set avatar_mime = $2, avatar_data = $3, avatar_updated_at = now()
        where id = $1`,
      [user.id, mimetype, buffer.toString('base64')],
    );

    await logAudit(request, user.id, 'user.avatar.update', 'user', { userId: user.id });
    return { user: await userWithAvatar(user.id) };
  });

  app.delete('/me/avatar', async (request) => {
    const user = await requireUser(request);

    await query(
      `update users
          set avatar_mime = null, avatar_data = null, avatar_updated_at = null
        where id = $1`,
      [user.id],
    );

    await logAudit(request, user.id, 'user.avatar.delete', 'user', { userId: user.id });
    return { user: await userWithAvatar(user.id) };
  });

  app.get('/users/:userId/avatar', async (request, reply) => {
    // Avatars are shown in shared lists, so any signed-in user may read them —
    // but they are not public, hence the session requirement.
    await requireUser(request);
    const { userId } = request.params as { userId: string };

    const row = await one<{ mime: string | null; data: string | null; updatedAt: Date | null }>(
      `select avatar_mime as mime, avatar_data as data, avatar_updated_at as "updatedAt"
         from users
        where id = $1`,
      [userId],
    );
    if (!row || !row.mime || !row.data) {
      throw new HttpError(404, 'Аватар не найден', 'avatar_not_found');
    }

    const etag = `"${row.updatedAt ? row.updatedAt.getTime() : 0}"`;
    reply.header('etag', etag);
    reply.header('cache-control', 'private, max-age=86400');
    if (request.headers['if-none-match'] === etag) {
      return reply.status(304).send();
    }

    return reply
      .header('content-type', row.mime)
      .header('content-length', String(Buffer.byteLength(row.data, 'base64')))
      .send(Buffer.from(row.data, 'base64'));
  });
}
