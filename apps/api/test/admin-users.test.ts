import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { one, query } from '../src/db.js';
import { Client, registerUser, startApp, uniqueEmail } from './helpers.js';

describe('создание пользователей администратором', () => {
  let app: FastifyInstance;
  let admin: Awaited<ReturnType<typeof registerUser>>;

  beforeAll(async () => {
    app = await startApp();
    admin = await registerUser(app, { name: 'Администратор Vault' });
    await query('update users set is_system_admin = true where id = $1', [admin.userId]);
  });

  afterEach(async () => {
    await query("delete from system_settings where key = 'registration.allowedDomains'");
  });

  afterAll(async () => {
    await app.close();
  });

  it('администратор создаёт пользователя с личным пространством', async () => {
    const email = uniqueEmail('manual');
    const created = await admin.request('POST', '/admin/users', {
      email: ` ${email.toUpperCase()} `,
      name: '  Иван Петров ',
      password: 'manual-pass-1',
    });
    expect(created.statusCode).toBe(201);
    const user = admin.json(created).user;
    expect(user).toMatchObject({
      email,
      name: 'Иван Петров',
      isSystemAdmin: false,
    });

    // Пользователь сразу может войти с выданным паролем.
    const client = new Client(app);
    const login = await client.request('POST', '/auth/login', {
      email,
      password: 'manual-pass-1',
    });
    expect(login.statusCode).toBe(200);
    expect(client.json(login).user.id).toBe(user.id);

    const workspace = await one<{ id: string; name: string; kind: string; role: string }>(
      `select w.id, w.name, w.kind, m.role
         from workspaces w
         join memberships m on m.workspace_id = w.id
        where m.user_id = $1`,
      [user.id],
    );
    expect(workspace).toMatchObject({ name: 'Личное пространство', kind: 'personal', role: 'owner' });

    const listed = admin.json(await admin.request('GET', '/admin/users')).users;
    expect(listed).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: user.id, email, workspaces: 1 })]),
    );

    const audit = await one<{ action: string }>(
      `select action from audit_log
        where action = 'system.user.create' and meta->>'email' = $1`,
      [email],
    );
    expect(audit?.action).toBe('system.user.create');
  });

  it('флаг администратора Vault выдаётся при создании', async () => {
    const email = uniqueEmail('manual-admin');
    const created = await admin.request('POST', '/admin/users', {
      email,
      name: 'Второй администратор',
      password: 'manual-pass-2',
      isSystemAdmin: true,
    });
    expect(created.statusCode).toBe(201);
    expect(admin.json(created).user.isSystemAdmin).toBe(true);

    const client = new Client(app);
    await client.request('POST', '/auth/login', { email, password: 'manual-pass-2' });
    const me = client.json(await client.request('GET', '/me'));
    expect(me.user.isSystemAdmin).toBe(true);
  });

  it('занятый email, короткий пароль и закрытый домен отклоняются', async () => {
    const email = uniqueEmail('manual-taken');
    const first = await admin.request('POST', '/admin/users', {
      email,
      name: 'Первый',
      password: 'manual-pass-3',
    });
    expect(first.statusCode).toBe(201);

    const taken = await admin.request('POST', '/admin/users', {
      email,
      name: 'Второй',
      password: 'manual-pass-3',
    });
    expect(taken.statusCode).toBe(409);
    expect(admin.json(taken).code).toBe('email_taken');

    const short = await admin.request('POST', '/admin/users', {
      email: uniqueEmail('manual-short'),
      name: 'Короткий пароль',
      password: 'short',
    });
    expect(short.statusCode).toBe(400);
    expect(admin.json(short).code).toBe('password_too_short');

    const invalid = await admin.request('POST', '/admin/users', {
      email: 'not-an-email',
      name: 'Без адреса',
      password: 'manual-pass-4',
    });
    expect(invalid.statusCode).toBe(400);
    expect(admin.json(invalid).code).toBe('validation_error');

    await admin.request('PATCH', '/admin/settings', {
      registration: { allowedDomains: ['example.com'] },
    });
    const closed = await admin.request('POST', '/admin/users', {
      email: 'stranger@partner.test',
      name: 'Чужой домен',
      password: 'manual-pass-5',
    });
    expect(closed.statusCode).toBe(403);
    expect(admin.json(closed).code).toBe('registration_domain_closed');
  });

  it('обычный пользователь не может создавать пользователей', async () => {
    const user = await registerUser(app);
    const response = await user.request('POST', '/admin/users', {
      email: uniqueEmail('manual-denied'),
      name: 'Нельзя',
      password: 'manual-pass-6',
    });
    expect(response.statusCode).toBe(403);
    expect(user.json(response).code).toBe('forbidden');
  });
});
