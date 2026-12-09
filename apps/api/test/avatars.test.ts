import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  attachmentPayload,
  Client,
  createOrganization,
  registerUser,
  startApp,
} from './helpers.js';
import { one } from '../src/db.js';

// A 1x1 pixel PNG — enough for the API, which stores whatever the client sends.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function uploadAvatar(
  client: Client,
  content = PNG,
  contentType = 'image/png',
): Promise<ReturnType<Client['request']>> {
  const { payload, headers } = attachmentPayload('avatar.png', content, 'file', contentType);
  return client.request('PUT', '/me/avatar', payload, headers);
}

describe('аватар профиля', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('загружает аватар и отдаёт его по GET', async () => {
    const fresh = await registerUser(app);
    const upload = await uploadAvatar(fresh);
    expect(upload.statusCode).toBe(200);
    const uploaded = fresh.json(upload);
    expect(uploaded.user.avatarUpdatedAt).toBeTruthy();

    const image = await fresh.request('GET', `/users/${fresh.userId}/avatar`);
    expect(image.statusCode).toBe(200);
    expect(image.headers['content-type']).toBe('image/png');
    expect(image.rawPayload.equals(PNG)).toBe(true);
    expect(image.headers['cache-control']).toBe('private, max-age=86400');

    const me = fresh.json(await fresh.request('GET', '/me'));
    expect(me.user.avatarUpdatedAt).toBe(uploaded.user.avatarUpdatedAt);
  });

  it('возвращает 304 при совпадении ETag', async () => {
    const fresh = await registerUser(app);
    await uploadAvatar(fresh);
    const first = await fresh.request('GET', `/users/${fresh.userId}/avatar`);
    const etag = first.headers.etag as string;
    expect(etag).toBeTruthy();

    const cached = await fresh.request('GET', `/users/${fresh.userId}/avatar`, undefined, {
      'if-none-match': etag,
    });
    expect(cached.statusCode).toBe(304);
  });

  it('удаляет аватар', async () => {
    const fresh = await registerUser(app);
    await uploadAvatar(fresh);
    const removed = await fresh.request('DELETE', '/me/avatar');
    expect(removed.statusCode).toBe(200);
    expect(fresh.json(removed).user.avatarUpdatedAt).toBeNull();

    const image = await fresh.request('GET', `/users/${fresh.userId}/avatar`);
    expect(image.statusCode).toBe(404);
    expect(fresh.json(image).code).toBe('avatar_not_found');
  });

  it('проверяет тип файла, размер и авторизацию', async () => {
    const fresh = await registerUser(app);

    const wrongType = await uploadAvatar(fresh, PNG, 'text/plain');
    expect(wrongType.statusCode).toBe(400);
    expect(fresh.json(wrongType).code).toBe('unsupported_avatar_type');

    const tooBig = await uploadAvatar(fresh, Buffer.alloc(2 * 1024 * 1024 + 1024, 1));
    expect(tooBig.statusCode).toBe(413);
    expect(fresh.json(tooBig).code).toBe('file_too_large');

    const anonymous = new Client(app);
    const anonymousUpload = await uploadAvatar(anonymous);
    expect(anonymousUpload.statusCode).toBe(401);
    const anonymousGet = await anonymous.request('GET', `/users/${fresh.userId}/avatar`);
    expect(anonymousGet.statusCode).toBe(401);
  });

  it('отдаёт avatarUpdatedAt в списках участников и в админке', async () => {
    const fresh = await registerUser(app);
    await uploadAvatar(fresh);
    const workspace = await createOrganization(fresh, 'Аватары');

    const members = fresh.json(await fresh.request('GET', `/workspaces/${workspace.id}/members`));
    const self = members.members.find((member: { id: string }) => member.id === fresh.userId);
    expect(self.avatarUpdatedAt).toBeTruthy();

    const admin = await registerUser(app);
    await one('update users set is_system_admin = true where id = $1', [admin.userId]);
    const users = admin.json(await admin.request('GET', '/admin/users'));
    const listed = users.users.find((entry: { id: string }) => entry.id === fresh.userId);
    expect(listed.avatarUpdatedAt).toBeTruthy();
  });

  it('пишет аватар в журнал аудита', async () => {
    const actor = await registerUser(app);
    await one('update users set is_system_admin = true where id = $1', [actor.userId]);
    await uploadAvatar(actor);
    const log = actor.json(await actor.request('GET', '/admin/audit?limit=20'));
    const action = log.items.find(
      (entry: { action: string; actorId: string | null }) =>
        entry.action === 'user.avatar.update' && entry.actorId === actor.userId,
    );
    expect(action).toBeTruthy();
  });
});
