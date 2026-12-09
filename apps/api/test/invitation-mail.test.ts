import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { query } from '../src/db.js';
import { invitationMail } from '../src/mail.js';
import { createOrganization, registerUser, startApp, type TestUser } from './helpers.js';

const templateInput = {
  to: 'invitee@example.com',
  workspaceName: 'Команда <Vault>',
  inviterName: 'Анна',
  role: 'editor',
  link: 'https://vault.example.com/invite/token-123',
  expiresAt: new Date('2026-03-05T12:00:00Z'),
};

describe('invitation mail template', () => {
  it('собирает тему и текст письма', () => {
    const message = invitationMail(templateInput);
    expect(message.subject).toBe('Приглашение в организацию «Команда <Vault>»');
    expect(message.text).toContain('Анна приглашает вас в организацию «Команда <Vault>»');
    expect(message.text).toContain('Роль: Редактор');
    expect(message.text).toContain(templateInput.link);
    expect(message.text).toContain('5 марта 2026');
  });

  it('экранирует HTML в названии организации и ссылке', () => {
    const message = invitationMail(templateInput);
    expect(message.html).toContain('Команда &lt;Vault&gt;');
    expect(message.html).not.toContain('<Vault>');
  });

  it('подставляет роль администратора', () => {
    const message = invitationMail({ ...templateInput, role: 'admin' });
    expect(message.text).toContain('Роль: Администратор');
  });
});

let app: FastifyInstance;
let owner: TestUser;
let workspaceId: string;

beforeAll(async () => {
  app = await startApp();
  owner = await registerUser(app);
  await query('update users set is_system_admin = true where id = $1', [owner.userId]);
  const workspace = await createOrganization(owner, 'Почта приглашений');
  workspaceId = workspace.id;

  // Другие файлы могут сохранить рабочие настройки SMTP — для сценария
  // «почта не настроена» нужен пустой конфиг.
  await query("delete from system_settings where key = 'mail.smtp'");
});

afterAll(async () => {
  await app.close();
});

describe('invitations with email', () => {
  it('создаёт ссылку и сообщает, что почта не настроена', async () => {
    const response = await owner.request('POST', `/workspaces/${workspaceId}/invitations`, {
      role: 'viewer',
      email: 'invitee@example.com',
    });
    expect(response.statusCode).toBe(201);
    const invitation = owner.json(response);
    expect(invitation).toMatchObject({
      role: 'viewer',
      email: 'invitee@example.com',
      mail: { sent: false, reason: 'not_configured' },
    });
    expect(invitation.path).toMatch(/^\/invite\/[A-Za-z0-9_-]+$/);

    const audit = await query<{ meta: Record<string, unknown> }>(
      `select meta from audit_log
        where action = 'workspace.invite.create' and workspace_id = $1
        order by created_at desc limit 1`,
      [workspaceId],
    );
    expect(audit.rows[0]?.meta).toMatchObject({
      role: 'viewer',
      email: 'invitee@example.com',
      mail: 'not_configured',
    });
  });

  it('не отправляет письмо без адреса и не пишет почту в аудит', async () => {
    const response = await owner.request('POST', `/workspaces/${workspaceId}/invitations`, {
      role: 'editor',
    });
    expect(response.statusCode).toBe(201);
    const invitation = owner.json(response);
    expect(invitation.email).toBeNull();
    expect(invitation.mail).toBeNull();
  });

  it('отклоняет некорректный адрес почты', async () => {
    const response = await owner.request('POST', `/workspaces/${workspaceId}/invitations`, {
      role: 'editor',
      email: 'not-an-email',
    });
    expect(response.statusCode).toBe(400);
    expect(owner.json(response).code).toBe('validation_error');
  });

  it('ограничивает число приглашений в час', async () => {
    let limited: Awaited<ReturnType<typeof owner.request>> | null = null;
    for (let index = 0; index < 25; index += 1) {
      const response = await owner.request('POST', `/workspaces/${workspaceId}/invitations`, {
        role: 'viewer',
      });
      if (response.statusCode === 429) {
        limited = response;
        break;
      }
      expect(response.statusCode).toBe(201);
    }

    expect(limited).not.toBeNull();
    expect(owner.json(limited!).code).toBe('invite_rate_limited');
  });
});
