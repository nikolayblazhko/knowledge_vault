import crypto from 'node:crypto';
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
  type Client,
} from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await startApp();
});

afterAll(async () => {
  await app.close();
});

async function organizationWithMembers(): Promise<{
  owner: Client;
  editor: Client;
  viewer: Client;
  workspaceId: string;
}> {
  const owner = await registerUser(app);
  const org = await createOrganization(owner, 'Доступ к vault');
  const editor = await registerUser(app);
  const viewer = await registerUser(app);
  await acceptInvitation(editor, (await inviteMember(owner, org.id, 'editor')).token);
  await acceptInvitation(viewer, (await inviteMember(owner, org.id, 'viewer')).token);
  return { owner, editor, viewer, workspaceId: org.id };
}

async function createDepartment(owner: Client, workspaceId: string, name: string): Promise<string> {
  const response = await owner.request('POST', `/workspaces/${workspaceId}/departments`, { name });
  expect(response.statusCode).toBe(201);
  return owner.json(response).department.id;
}

describe('vault access', () => {
  it('в режиме workspace роль в организации определяет доступ', async () => {
    const { owner, editor, viewer, workspaceId } = await organizationWithMembers();
    const vault = await createVault(owner, workspaceId);

    const editorView = await editor.request('GET', `/vaults/${vault.id}`);
    expect(editorView.statusCode).toBe(200);

    const editorNote = await createNote(editor, vault.id, { title: 'Правка редактора' });
    expect(editorNote.path).toBe('Правка редактора.md');

    const viewerView = await viewer.request('GET', `/vaults/${vault.id}`);
    expect(viewerView.statusCode).toBe(200);

    const viewerNote = await viewer.request('POST', `/vaults/${vault.id}/note`, {
      title: 'Правка наблюдателя',
    });
    expect(viewerNote.statusCode).toBe(403);
    expect(viewer.json(viewerNote).code).toBe('forbidden');
  });

  it('restricted vault скрыт от участников без явного доступа', async () => {
    const { owner, editor, workspaceId } = await organizationWithMembers();
    const vault = await createVault(owner, workspaceId);

    const restricted = await owner.request('PUT', `/vaults/${vault.id}/access`, {
      accessMode: 'restricted',
      members: [{ userId: owner.userId, role: 'admin' }],
    });
    expect(restricted.statusCode).toBe(200);

    const opened = await editor.request('GET', `/vaults/${vault.id}`);
    expect(opened.statusCode).toBe(404);
    expect(editor.json(opened).code).toBe('vault_not_found');

    const note = await editor.request('POST', `/vaults/${vault.id}/note`, { title: 'Скрытая' });
    expect(note.statusCode).toBe(404);
    expect(editor.json(note).code).toBe('vault_not_found');

    const list = await editor.request('GET', '/vaults');
    const ids = editor.json(list).vaults.map((entry: { id: string }) => entry.id);
    expect(ids).not.toContain(vault.id);
  });

  it('явный доступ выдаёт роль в vault и обновляется', async () => {
    const { owner, editor, workspaceId } = await organizationWithMembers();
    const vault = await createVault(owner, workspaceId);

    await owner.request('PUT', `/vaults/${vault.id}/access`, {
      accessMode: 'restricted',
      members: [
        { userId: owner.userId, role: 'admin' },
        { userId: editor.userId, role: 'viewer' },
      ],
    });

    const asViewer = await editor.request('GET', `/vaults/${vault.id}`);
    expect(asViewer.statusCode).toBe(200);
    expect(editor.json(asViewer).vault.accessMode).toBe('restricted');

    const denied = await createNoteRaw(editor, vault.id);
    expect(denied.statusCode).toBe(403);
    expect(editor.json(denied).code).toBe('forbidden');

    const upgraded = await owner.request('PUT', `/vaults/${vault.id}/access`, {
      accessMode: 'restricted',
      members: [
        { userId: owner.userId, role: 'admin' },
        { userId: editor.userId, role: 'editor' },
      ],
    });
    expect(upgraded.statusCode).toBe(200);

    const note = await createNote(editor, vault.id, { title: 'После повышения' });
    expect(note.path).toBe('После повышения.md');
  });

  it('отдел выдаёт доступ участникам и переопределяется ролью в отделе', async () => {
    const { owner, editor, workspaceId } = await organizationWithMembers();
    const vault = await createVault(owner, workspaceId);
    const departmentId = await createDepartment(owner, workspaceId, 'Редакция');

    const added = await owner.request('POST', `/departments/${departmentId}/members`, {
      userId: editor.userId,
      role: 'viewer',
    });
    expect(added.statusCode).toBe(201);

    const restricted = await owner.request('PUT', `/vaults/${vault.id}/access`, {
      accessMode: 'restricted',
      departmentId,
    });
    expect(restricted.statusCode).toBe(200);

    const asDepartmentViewer = await editor.request('GET', `/vaults/${vault.id}`);
    expect(asDepartmentViewer.statusCode).toBe(200);

    const denied = await createNoteRaw(editor, vault.id);
    expect(denied.statusCode).toBe(403);

    const promoted = await owner.request(
      'PATCH',
      `/departments/${departmentId}/members/${editor.userId}`,
      { role: 'editor' },
    );
    expect(promoted.statusCode).toBe(200);

    const note = await createNote(editor, vault.id, { title: 'Заметка отдела' });
    expect(note.path).toBe('Заметка отдела.md');
  });

  it('режим restricted меняет только администратор и проверяет участников', async () => {
    const { owner, editor, workspaceId } = await organizationWithMembers();
    const vault = await createVault(owner, workspaceId);

    const forbidden = await editor.request('PUT', `/vaults/${vault.id}/access`, {
      accessMode: 'restricted',
    });
    expect(forbidden.statusCode).toBe(403);

    const unknownUser = await owner.request('PUT', `/vaults/${vault.id}/access`, {
      accessMode: 'restricted',
      members: [{ userId: crypto.randomUUID(), role: 'viewer' }],
    });
    expect(unknownUser.statusCode).toBe(400);
    expect(owner.json(unknownUser).code).toBe('not_member');

    const unknownDepartment = await owner.request('PUT', `/vaults/${vault.id}/access`, {
      accessMode: 'restricted',
      departmentId: crypto.randomUUID(),
    });
    expect(unknownDepartment.statusCode).toBe(400);
    expect(owner.json(unknownDepartment).code).toBe('department_not_found');

    const overview = await owner.request('GET', `/workspaces/${workspaceId}/vault-access`);
    expect(overview.statusCode).toBe(200);
    expect(owner.json(overview).vaults).toEqual([
      expect.objectContaining({ id: vault.id, accessMode: 'workspace', explicitMembers: 0 }),
    ]);

    const editorOverview = await editor.request('GET', `/workspaces/${workspaceId}/vault-access`);
    expect(editorOverview.statusCode).toBe(403);
  });

  it('нельзя отрезать себя от vault при закрытии доступа', async () => {
    const { owner, editor, workspaceId } = await organizationWithMembers();
    const vault = await createVault(owner, workspaceId);

    await owner.request('PUT', `/vaults/${vault.id}/access`, {
      accessMode: 'restricted',
      members: [{ userId: editor.userId, role: 'admin' }],
    });

    const withoutSelf = await editor.request('PUT', `/vaults/${vault.id}/access`, {
      accessMode: 'restricted',
      members: [],
    });
    expect(withoutSelf.statusCode).toBe(400);
    expect(editor.json(withoutSelf).code).toBe('would_lose_access');
  });
});

function createNoteRaw(client: Client, vaultId: string) {
  return client.request('POST', `/vaults/${vaultId}/note`, { title: 'Запрещённая' });
}
