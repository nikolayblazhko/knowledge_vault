import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  acceptInvitation,
  createNote,
  createOrganization,
  createVault,
  inviteMember,
  registerUser,
  startApp,
} from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await startApp();
});

afterAll(async () => {
  await app.close();
});

describe('workspace roles', () => {
  it('приглашение выдаёт роль, а повторное принятие отклоняется', async () => {
    const owner = await registerUser(app);
    const org = await createOrganization(owner, 'Роли: приглашения');

    const member = await registerUser(app);
    const invite = await inviteMember(owner, org.id, 'editor');
    expect(invite.path).toBe(`/invite/${invite.token}`);

    const accepted = await member.request('POST', `/invitations/${invite.token}/accept`);
    expect(accepted.statusCode).toBe(200);
    expect(member.json(accepted).workspace).toMatchObject({ id: org.id, role: 'editor' });

    const members = await owner.request('GET', `/workspaces/${org.id}/members`);
    expect(members.statusCode).toBe(200);
    expect(member.json(members).members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: owner.userId, role: 'owner' }),
        expect.objectContaining({ id: member.userId, role: 'editor' }),
      ]),
    );

    const reused = await member.request('POST', `/invitations/${invite.token}/accept`);
    expect(reused.statusCode).toBe(409);
    expect(member.json(reused).code).toBe('invitation_used');

    const unknown = await member.request('POST', '/invitations/unknown-token/accept');
    expect(unknown.statusCode).toBe(404);
    expect(member.json(unknown).code).toBe('invitation_not_found');
  });

  it('редактор работает с заметками, но не управляет организацией', async () => {
    const owner = await registerUser(app);
    const org = await createOrganization(owner, 'Роли: редактор');
    const editor = await registerUser(app);
    await acceptInvitation(editor, (await inviteMember(owner, org.id, 'editor')).token);

    const vault = await createVault(editor, org.id, 'Vault редактора');
    const note = await createNote(editor, vault.id, { title: 'Заметка редактора' });
    expect(note.path).toBe('Заметка редактора.md');

    const invitation = await editor.request('POST', `/workspaces/${org.id}/invitations`, {
      role: 'viewer',
    });
    expect(invitation.statusCode).toBe(403);
    expect(editor.json(invitation).code).toBe('forbidden');

    const roleChange = await editor.request(
      'PATCH',
      `/workspaces/${org.id}/members/${owner.userId}`,
      { role: 'viewer' },
    );
    expect(roleChange.statusCode).toBe(403);

    const removal = await editor.request('DELETE', `/workspaces/${org.id}`);
    expect(removal.statusCode).toBe(403);
    expect(editor.json(removal).code).toBe('forbidden');
  });

  it('администратор управляет участниками, но не владельцем', async () => {
    const owner = await registerUser(app);
    const org = await createOrganization(owner, 'Роли: администратор');
    const admin = await registerUser(app);
    await acceptInvitation(admin, (await inviteMember(owner, org.id, 'admin')).token);

    const viewer = await registerUser(app);
    const invite = await inviteMember(admin, org.id, 'viewer');
    await acceptInvitation(viewer, invite.token);

    const promote = await admin.request('PATCH', `/workspaces/${org.id}/members/${viewer.userId}`, {
      role: 'editor',
    });
    expect(promote.statusCode).toBe(200);

    const demoteOwner = await admin.request(
      'PATCH',
      `/workspaces/${org.id}/members/${owner.userId}`,
      { role: 'viewer' },
    );
    expect(demoteOwner.statusCode).toBe(403);
    expect(admin.json(demoteOwner).code).toBe('owner_immutable');

    const removeViewer = await admin.request(
      'DELETE',
      `/workspaces/${org.id}/members/${viewer.userId}`,
    );
    expect(removeViewer.statusCode).toBe(200);

    const removeOwner = await admin.request(
      'DELETE',
      `/workspaces/${org.id}/members/${owner.userId}`,
    );
    expect(removeOwner.statusCode).toBe(403);
    expect(admin.json(removeOwner).code).toBe('owner_immutable');
  });

  it('удалённый участник теряет доступ к пространству и его vault', async () => {
    const owner = await registerUser(app);
    const org = await createOrganization(owner, 'Роли: удаление');
    const vault = await createVault(owner, org.id);

    const editor = await registerUser(app);
    await acceptInvitation(editor, (await inviteMember(owner, org.id, 'editor')).token);

    const before = await editor.request('GET', `/vaults/${vault.id}`);
    expect(before.statusCode).toBe(200);

    const removed = await owner.request('DELETE', `/workspaces/${org.id}/members/${editor.userId}`);
    expect(removed.statusCode).toBe(200);

    const after = await editor.request('GET', `/vaults/${vault.id}`);
    expect(after.statusCode).toBe(404);
    expect(editor.json(after).code).toBe('vault_not_found');

    const members = await editor.request('GET', `/workspaces/${org.id}/members`);
    expect(members.statusCode).toBe(404);
    expect(editor.json(members).code).toBe('workspace_not_found');
  });
});
