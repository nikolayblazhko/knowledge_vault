import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { query } from '../src/db.js';
import { registerUser, startApp, type TestUser } from './helpers.js';

let app: FastifyInstance;
let admin: TestUser;
let member: TestUser;

beforeAll(async () => {
  app = await startApp();
  admin = await registerUser(app);
  await query('update users set is_system_admin = true where id = $1', [admin.userId]);
  member = await registerUser(app);
});

afterAll(async () => {
  await app.close();
});

describe('mail settings', () => {
  it('хранит SMTP-настройки и не возвращает пароль', async () => {
    const initial = await admin.request('GET', '/admin/mail');
    expect(initial.statusCode).toBe(200);
    expect(admin.json(initial).settings).toMatchObject({
      host: '',
      port: 587,
      secure: false,
      hasPassword: false,
    });

    const saved = await admin.request('PATCH', '/admin/mail', {
      host: 'smtp.example.com',
      port: 465,
      secure: true,
      username: 'vault@example.com',
      password: 'super-secret',
      fromName: 'Vault',
      fromAddress: 'vault@example.com',
    });
    expect(saved.statusCode).toBe(200);
    const settings = admin.json(saved).settings;
    expect(settings).toMatchObject({
      host: 'smtp.example.com',
      port: 465,
      secure: true,
      username: 'vault@example.com',
      fromAddress: 'vault@example.com',
      hasPassword: true,
    });
    expect(settings).not.toHaveProperty('password');
    expect(JSON.stringify(settings)).not.toContain('super-secret');

    const reloaded = await admin.request('GET', '/admin/mail');
    expect(admin.json(reloaded).settings).toMatchObject({
      host: 'smtp.example.com',
      port: 465,
      hasPassword: true,
    });

    const withoutPassword = await admin.request('PATCH', '/admin/mail', {
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      username: 'vault@example.com',
      fromName: 'Vault',
      fromAddress: 'vault@example.com',
    });
    expect(withoutPassword.statusCode).toBe(200);
    expect(admin.json(withoutPassword).settings.hasPassword).toBe(true);
  });

  it('проверяет ввод и права администратора системы', async () => {
    const invalid = await admin.request('PATCH', '/admin/mail', {
      host: '',
      port: 70_000,
      secure: false,
      username: '',
      fromName: 'Vault',
      fromAddress: 'not-an-email',
    });
    expect(invalid.statusCode).toBe(400);
    expect(admin.json(invalid).code).toBe('validation_error');

    const forbidden = await member.request('GET', '/admin/mail');
    expect(forbidden.statusCode).toBe(403);

    const invalidTest = await admin.request('POST', '/admin/mail/test', {
      to: 'not-an-email',
    });
    expect(invalidTest.statusCode).toBe(400);
    expect(admin.json(invalidTest).code).toBe('validation_error');
  });
});
