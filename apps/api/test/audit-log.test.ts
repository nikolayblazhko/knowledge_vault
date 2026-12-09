import { beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Client, createOrganization, registerUser, startApp, type TestUser } from './helpers.js';
import { query } from '../src/db.js';

let app: FastifyInstance;
let admin: TestUser;
let member: TestUser;
let organizationId: string;

beforeAll(async () => {
  app = await startApp();
  admin = await registerUser(app, { name: 'Админ Аудита' });
  await query('update users set is_system_admin = true where id = $1', [admin.userId]);
  member = await registerUser(app, { name: 'Иван Петров' });
  const organization = await createOrganization(member, 'Аудит Org');
  organizationId = organization.id;
});

describe('GET /admin/audit', () => {
  it('is limited to system administrators', async () => {
    const response = await member.request('GET', '/admin/audit');
    expect(response.statusCode).toBe(403);
  });

  it('returns newest entries first with a keyset cursor', async () => {
    const first = await admin.request('GET', '/admin/audit?limit=2');
    expect(first.statusCode).toBe(200);
    const page = admin.json(first);
    expect(page.items).toHaveLength(2);
    expect(Number(page.items[0].id)).toBeGreaterThan(Number(page.items[1].id));
    expect(page.nextCursor).toBe(page.items[1].id);

    const second = admin.request('GET', `/admin/audit?limit=2&cursor=${page.nextCursor}`);
    const next = admin.json(await second);
    expect(next.items.length).toBeGreaterThan(0);
    expect(Number(next.items[0].id)).toBeLessThan(Number(page.items[1].id));
  });

  it('joins actor and workspace names and filters by action', async () => {
    const response = await admin.request('GET', '/admin/audit?action=workspace.create&limit=20');
    const entry = admin
      .json(response)
      .items.find((item: { workspaceId: string }) => item.workspaceId === organizationId);
    expect(entry).toBeTruthy();
    expect(entry).toMatchObject({
      action: 'workspace.create',
      entity: 'workspace',
      actorId: member.userId,
      actorName: 'Иван Петров',
      actorEmail: member.email,
      workspaceName: 'Аудит Org',
      meta: { name: 'Аудит Org' },
    });
    expect(entry.createdAt).toEqual(expect.any(String));
  });

  it('searches across action, entity and metadata', async () => {
    const response = await admin.request('GET', '/admin/audit?search=Аудит%20Org&limit=20');
    expect(response.statusCode).toBe(200);
    const items = admin.json(response).items;
    expect(items.some((item: { workspaceId: string }) => item.workspaceId === organizationId)).toBe(
      true,
    );
  });

  it('filters by date range', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const response = await admin.request(
      `GET`,
      `/admin/audit?action=workspace.create&from=${today}&to=${today}&limit=20`,
    );
    expect(response.statusCode).toBe(200);
    expect(admin.json(response).items.length).toBeGreaterThan(0);

    const past = await admin.request(
      'GET',
      '/admin/audit?action=workspace.create&to=2000-01-01&limit=20',
    );
    expect(past.statusCode).toBe(200);
    expect(admin.json(past).items).toEqual([]);
  });

  it('rejects malformed filters', async () => {
    const badDate = await admin.request('GET', '/admin/audit?from=2026-02-31');
    expect(badDate.statusCode).toBe(400);
    expect(admin.json(badDate).code).toBe('validation_error');

    const badLimit = await admin.request('GET', '/admin/audit?limit=0');
    expect(badLimit.statusCode).toBe(400);

    const badCursor = await admin.request('GET', '/admin/audit?cursor=1%20or%201');
    expect(badCursor.statusCode).toBe(400);
  });

  it('scrubs credentials and caps oversized metadata values', async () => {
    await query(
      `insert into audit_log (action, entity, meta) values ('test.secret', 'test', $1::jsonb)`,
      [
        JSON.stringify({
          password: 'hunter2',
          tokenHash: 'abc',
          nested: { apiKey: 'k-1', note: 'ok' },
          longText: 'x'.repeat(600),
          count: 3,
        }),
      ],
    );

    const response = await admin.request('GET', '/admin/audit?action=test.secret');
    const meta = admin.json(response).items[0].meta;
    expect(meta).toMatchObject({
      password: '[скрыто]',
      tokenHash: '[скрыто]',
      nested: { apiKey: '[скрыто]', note: 'ok' },
      count: 3,
    });
    expect(meta.longText).toHaveLength(501);
    expect(meta.longText.endsWith('…')).toBe(true);
  });

  it('records failed logins and logouts', async () => {
    const intruder = new Client(app) as TestUser;
    intruder.password = 'wrong-password';
    intruder.email = member.email;
    const failed = await intruder.request('POST', '/auth/login', {
      email: member.email,
      password: 'wrong-password',
    });
    expect(failed.statusCode).toBe(401);

    const unknown = new Client(app);
    unknown.email = 'ghost@example.com';
    const unknownAttempt = await unknown.request('POST', '/auth/login', {
      email: 'ghost@example.com',
      password: 'wrong-password',
    });
    expect(unknownAttempt.statusCode).toBe(401);

    const failedEntries = admin.json(await admin.request('GET', '/admin/audit?action=user.login_failed')).items;
    expect(failedEntries[0]).toMatchObject({
      actorId: null,
      meta: { email: 'ghost@example.com', reason: 'unknown_email' },
    });
    expect(
      failedEntries.some(
        (item: { meta: { email: string; reason: string } }) =>
          item.meta.email === member.email && item.meta.reason === 'bad_password',
      ),
    ).toBe(true);

    const session = new Client(app) as TestUser;
    session.email = member.email;
    session.password = member.password;
    const loginResponse = await session.request('POST', '/auth/login', {
      email: member.email,
      password: member.password,
    });
    expect(loginResponse.statusCode).toBe(200);
    const logout = await session.request('POST', '/auth/logout');
    expect(logout.statusCode).toBe(200);

    const logoutEntries = admin.json(
      await admin.request('GET', `/admin/audit?action=user.logout&actorId=${member.userId}`),
    ).items;
    expect(logoutEntries[0]).toMatchObject({ actorId: member.userId, action: 'user.logout' });
  });
});
