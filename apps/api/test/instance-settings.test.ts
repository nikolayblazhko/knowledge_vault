import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { one, query } from '../src/db.js';
import { Client, registerUser, startApp, uniqueEmail } from './helpers.js';

describe('настройки инсталляции', () => {
  let app: FastifyInstance;
  let admin: Awaited<ReturnType<typeof registerUser>>;

  beforeAll(async () => {
    app = await startApp();
    admin = await registerUser(app, { name: 'Администратор Vault' });
    await query('update users set is_system_admin = true where id = $1', [admin.userId]);
  });

  afterEach(async () => {
    await query('delete from system_settings');
  });

  afterAll(async () => {
    await app.close();
  });

  it('отдаёт публичную информацию об инсталляции без списка доменов', async () => {
    const response = await admin.request('GET', '/instance');
    expect(response.statusCode).toBe(200);
    expect(admin.json(response)).toEqual({
      registration: { enabled: true, domainHint: null },
      passwordMinLength: 8,
    });

    await admin.request('PATCH', '/admin/settings', {
      registration: { allowedDomains: ['Example.COM'] },
      security: { passwordMinLength: 12 },
    });
    const updated = admin.json(await admin.request('GET', '/instance'));
    expect(updated.registration).toEqual({ enabled: true, domainHint: 'example.com' });
    expect(updated.registration).not.toHaveProperty('allowedDomains');
    expect(updated.passwordMinLength).toBe(12);
  });

  it('закрывает настройки от обычных пользователей', async () => {
    const user = await registerUser(app);
    const read = await user.request('GET', '/admin/settings');
    expect(read.statusCode).toBe(403);
    expect(user.json(read).code).toBe('forbidden');

    const write = await user.request('PATCH', '/admin/settings', {
      organizationCreation: 'system_admins',
    });
    expect(write.statusCode).toBe(403);
  });

  it('нормализует список доменов и отклоняет мусор', async () => {
    const patch = await admin.request('PATCH', '/admin/settings', {
      registration: { allowedDomains: ['@Example.COM', 'example.com', 'team.example.com'] },
    });
    expect(patch.statusCode).toBe(200);
    expect(admin.json(patch).settings.registration.allowedDomains).toEqual([
      'example.com',
      'team.example.com',
    ]);

    const invalid = await admin.request('PATCH', '/admin/settings', {
      registration: { allowedDomains: ['not a domain'] },
    });
    expect(invalid.statusCode).toBe(400);
    expect(admin.json(invalid).code).toBe('invalid_domain');
  });

  it('ограничивает регистрацию разрешёнными доменами', async () => {
    await admin.request('PATCH', '/admin/settings', {
      registration: { allowedDomains: ['example.com'] },
    });

    const denied = new Client(app);
    const blocked = await denied.request('POST', '/auth/register', {
      email: uniqueEmail().replace('@example.com', '@evil-example.com'),
      name: 'Чужой',
      password: 'secret123',
    });
    expect(blocked.statusCode).toBe(403);
    expect(denied.json(blocked).code).toBe('registration_domain_closed');

    const allowed = await registerUser(app);
    expect(allowed.email.endsWith('@example.com')).toBe(true);
  });

  it('ограничивает создание организаций и отдаёт возможность в /me', async () => {
    const user = await registerUser(app);

    let me = user.json(await user.request('GET', '/me'));
    expect(me.capabilities).toEqual({ createOrganization: true });

    await admin.request('PATCH', '/admin/settings', {
      organizationCreation: 'system_admins',
    });

    const denied = await user.request('POST', '/workspaces', { name: 'Закрытая организация' });
    expect(denied.statusCode).toBe(403);
    expect(user.json(denied).code).toBe('organization_creation_forbidden');

    me = user.json(await user.request('GET', '/me'));
    expect(me.capabilities).toEqual({ createOrganization: false });

    const adminMe = admin.json(await admin.request('GET', '/me'));
    expect(adminMe.capabilities).toEqual({ createOrganization: true });

    const created = await admin.request('POST', '/workspaces', { name: 'Организация админа' });
    expect(created.statusCode).toBe(201);
  });

  it('применяет минимальную длину пароля к регистрации и смене пароля', async () => {
    await admin.request('PATCH', '/admin/settings', {
      security: { passwordMinLength: 12 },
    });

    const weak = new Client(app);
    const register = await weak.request('POST', '/auth/register', {
      email: uniqueEmail(),
      name: 'Слабый пароль',
      password: 'secret123',
    });
    expect(register.statusCode).toBe(400);
    expect(weak.json(register).code).toBe('password_too_short');

    const user = await registerUser(app, { password: 'long-enough-password' });
    const change = await user.request('POST', '/me/password', {
      current: user.password,
      next: 'short',
    });
    expect(change.statusCode).toBe(400);
    expect(user.json(change).error).toBe('Новый пароль — минимум 12 символов');

    const accepted = await user.request('POST', '/me/password', {
      current: user.password,
      next: 'another-long-password',
    });
    expect(accepted.statusCode).toBe(200);
  });

  it('применяет срок жизни сессии только к новым сессиям', async () => {
    await admin.request('PATCH', '/admin/settings', {
      security: { sessionTtlDays: 2 },
    });

    const fresh = new Client(app);
    const response = await fresh.request('POST', '/auth/login', {
      email: admin.email,
      password: admin.password,
    });
    expect(response.statusCode).toBe(200);

    const session = await one<{ expires_at: Date }>(
      'select expires_at from sessions where user_id = $1 order by created_at desc limit 1',
      [admin.userId],
    );
    const hours = (session!.expires_at.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(47);
    expect(hours).toBeLessThan(49);
  });

  it('завершает другие сессии администратора, сохраняя текущую', async () => {
    const other = new Client(app);
    const loginResponse = await other.request('POST', '/auth/login', {
      email: admin.email,
      password: admin.password,
    });
    expect(loginResponse.statusCode).toBe(200);
    expect(other.json(await other.request('GET', '/me')).user.id).toBe(admin.userId);

    const revoke = await admin.request('POST', '/admin/sessions/revoke-others');
    expect(revoke.statusCode).toBe(200);
    expect(admin.json(revoke).sessionsRevoked).toBeGreaterThanOrEqual(1);

    const otherMe = other.json(await other.request('GET', '/me'));
    expect(otherMe.user).toBeNull();
    expect(admin.json(await admin.request('GET', '/me')).user.id).toBe(admin.userId);
  });

  it('отклоняет неизвестные поля при сохранении настроек', async () => {
    const response = await admin.request('PATCH', '/admin/settings', {
      security: { passwordMinLength: 10, magic: true },
    });
    expect(response.statusCode).toBe(400);
    expect(admin.json(response).code).toBe('validation_error');
  });
});
