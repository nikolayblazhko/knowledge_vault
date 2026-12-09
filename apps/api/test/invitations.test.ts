import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { query } from '../src/db.js';
import { purgeInvitations } from '../src/invitations.js';
import {
  acceptInvitation,
  createOrganization,
  inviteMember,
  registerUser,
  startApp,
  type TestUser,
} from './helpers.js';

let app: FastifyInstance;
let owner: TestUser;
let member: TestUser;
let workspaceId: string;

beforeAll(async () => {
  app = await startApp();
  owner = await registerUser(app);
  member = await registerUser(app);
  const workspace = await createOrganization(owner, 'Приглашения');
  workspaceId = workspace.id;
});

afterAll(async () => {
  await app.close();
});

describe('pending invitations', () => {
  it('показывает ожидающие приглашения с ролью и адресом', async () => {
    const invite = await inviteMember(owner, workspaceId, 'admin');
    const detail = owner.json(
      await owner.request('POST', `/workspaces/${workspaceId}/invitations`, {
        role: 'editor',
        email: 'waiting@example.com',
      }),
    ) as { path: string };

    const response = await owner.request('GET', `/workspaces/${workspaceId}/invitations`);
    expect(response.statusCode).toBe(200);
    const { invitations } = owner.json(response) as {
      invitations: Array<{
        id: string;
        role: string;
        email: string | null;
        expiresAt: string;
        createdByName: string | null;
      }>;
    };

    expect(invitations).toHaveLength(2);
    // Новые приглашения сверху.
    expect(invitations[0]).toMatchObject({
      role: 'editor',
      email: 'waiting@example.com',
      createdByName: owner.name,
    });
    expect(invitations[1]).toMatchObject({ role: 'admin', email: null });
    expect(Number.isNaN(Date.parse(invitations[0].expiresAt))).toBe(false);
    expect(invite.token).toBeTruthy();
    expect(detail.path).toMatch(/^\/invite\//);
  });

  it('не показывает принятые приглашения', async () => {
    const invite = await inviteMember(owner, workspaceId, 'viewer');
    await acceptInvitation(member, invite.token);

    const response = await owner.request('GET', `/workspaces/${workspaceId}/invitations`);
    const { invitations } = owner.json(response) as { invitations: Array<{ role: string }> };
    expect(invitations.some((item) => item.role === 'viewer')).toBe(false);
  });

  it('не показывает истёкшие приглашения', async () => {
    const invite = await inviteMember(owner, workspaceId, 'viewer');
    const list = owner.json(
      await owner.request('GET', `/workspaces/${workspaceId}/invitations`),
    ) as { invitations: Array<{ id: string; role: string }> };
    const target = list.invitations.find((item) => item.role === 'viewer');
    expect(target).toBeDefined();
    expect(invite.token).toBeTruthy();

    await query(
      `update workspace_invitations set expires_at = now() - interval '1 minute'
        where id = $1`,
      [target!.id],
    );

    const response = await owner.request('GET', `/workspaces/${workspaceId}/invitations`);
    const { invitations } = owner.json(response) as { invitations: Array<{ id: string }> };
    expect(invitations.some((item) => item.id === target!.id)).toBe(false);
  });

  it('запрещает смотреть приглашения участнику без прав администратора', async () => {
    const response = await member.request('GET', `/workspaces/${workspaceId}/invitations`);
    expect(response.statusCode).toBe(403);
    expect(member.json(response).code).toBe('forbidden');
  });
});

describe('revoking invitations', () => {
  it('удаляет приглашение и пишет аудит', async () => {
    await inviteMember(owner, workspaceId, 'editor');
    const list = owner.json(
      await owner.request('GET', `/workspaces/${workspaceId}/invitations`),
    ) as { invitations: Array<{ id: string }> };
    const target = list.invitations[0];

    const response = await owner.request(
      'DELETE',
      `/workspaces/${workspaceId}/invitations/${target.id}`,
    );
    expect(response.statusCode).toBe(200);
    expect(owner.json(response)).toEqual({ ok: true });

    const remaining = owner.json(
      await owner.request('GET', `/workspaces/${workspaceId}/invitations`),
    ) as { invitations: Array<{ id: string }> };
    expect(remaining.invitations.some((item) => item.id === target.id)).toBe(false);

    const audit = await query<{ meta: Record<string, unknown> }>(
      `select meta from audit_log
        where action = 'workspace.invite.revoke' and workspace_id = $1
        order by created_at desc limit 1`,
      [workspaceId],
    );
    expect(audit.rows[0]?.meta).toMatchObject({ invitationId: target.id });
  });

  it('отвечает 404 на повторный отзыв и 400 на некорректный идентификатор', async () => {
    const invite = await inviteMember(owner, workspaceId, 'editor');
    const list = owner.json(
      await owner.request('GET', `/workspaces/${workspaceId}/invitations`),
    ) as { invitations: Array<{ id: string }> };
    expect(list.invitations.length).toBeGreaterThan(0);

    const first = await owner.request('DELETE', `/workspaces/${workspaceId}/invitations/${list.invitations[0].id}`);
    expect(first.statusCode).toBe(200);
    const second = await owner.request('DELETE', `/workspaces/${workspaceId}/invitations/${list.invitations[0].id}`);
    expect(second.statusCode).toBe(404);
    expect(owner.json(second).code).toBe('invitation_not_found');

    const invalid = await owner.request('DELETE', `/workspaces/${workspaceId}/invitations/not-a-uuid`);
    expect(invalid.statusCode).toBe(400);
    expect(owner.json(invalid).code).toBe('validation_error');
    expect(invite.token).toBeTruthy();
  });

  it('запрещает отзывать приглашения участнику без прав администратора', async () => {
    await inviteMember(owner, workspaceId, 'editor');
    const list = owner.json(
      await owner.request('GET', `/workspaces/${workspaceId}/invitations`),
    ) as { invitations: Array<{ id: string }> };
    const target = list.invitations[0];

    const response = await member.request(
      'DELETE',
      `/workspaces/${workspaceId}/invitations/${target.id}`,
    );
    expect(response.statusCode).toBe(403);
    expect(member.json(response).code).toBe('forbidden');
  });
});

describe('invitation counters', () => {
  it('считает ожидающие приглашения в списке пространств', async () => {
    await inviteMember(owner, workspaceId, 'editor');
    const list = owner.json(
      await owner.request('GET', `/workspaces/${workspaceId}/invitations`),
    ) as { invitations: Array<{ id: string }> };
    const expected = list.invitations.length;
    expect(expected).toBeGreaterThan(0);

    const me = owner.json(await owner.request('GET', '/me')) as {
      workspaces: Array<{ id: string; pendingInvitations?: number }>;
    };
    expect(me.workspaces.find((item) => item.id === workspaceId)?.pendingInvitations).toBe(
      expected,
    );

    await owner.request(
      'DELETE',
      `/workspaces/${workspaceId}/invitations/${list.invitations[0].id}`,
    );
    const after = owner.json(await owner.request('GET', '/me')) as {
      workspaces: Array<{ id: string; pendingInvitations?: number }>;
    };
    expect(after.workspaces.find((item) => item.id === workspaceId)?.pendingInvitations).toBe(
      expected - 1,
    );
  });

  it('не раскрывает счётчик участнику без прав администратора', async () => {
    const me = member.json(await member.request('GET', '/me')) as {
      workspaces: Array<{ id: string; pendingInvitations?: number }>;
    };
    expect(me.workspaces.find((item) => item.id === workspaceId)?.pendingInvitations).toBe(0);
  });
});

describe('purge', () => {
  it('удаляет принятые и истёкшие приглашения, оставляя ожидающие', async () => {
    const accepted = await inviteMember(owner, workspaceId, 'viewer');
    await acceptInvitation(member, accepted.token);

    await inviteMember(owner, workspaceId, 'viewer');
    const before = owner.json(
      await owner.request('GET', `/workspaces/${workspaceId}/invitations`),
    ) as { invitations: Array<{ id: string; role: string }> };
    const target = before.invitations.find((item) => item.role === 'viewer');
    expect(target).toBeDefined();
    await query(
      `update workspace_invitations set expires_at = now() - interval '1 day'
        where id = $1`,
      [target!.id],
    );

    const pending = await inviteMember(owner, workspaceId, 'editor');
    expect(pending.token).toBeTruthy();

    const removed = await purgeInvitations();
    expect(removed).toBeGreaterThanOrEqual(2);

    const leftovers = await query<{ id: string; role: string }>(
      `select id::text as id, role from workspace_invitations where workspace_id = $1`,
      [workspaceId],
    );
    expect(leftovers.rows.some((row) => row.id === target!.id)).toBe(false);
    expect(leftovers.rows.some((row) => row.role === 'viewer')).toBe(false);
    expect(leftovers.rows.length).toBeGreaterThan(0);
  });
});
