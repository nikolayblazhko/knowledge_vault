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
  uploadAttachment,
  type Client,
} from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await startApp();
});

afterAll(async () => {
  await app.close();
});

async function noteContent(client: Client, vaultId: string, notePath: string): Promise<string> {
  const response = await client.request(
    'GET',
    `/vaults/${vaultId}/note?path=${encodeURIComponent(notePath)}`,
  );
  expect(response.statusCode).toBe(200);
  return client.json(response).note.content;
}

describe('copying notes between vaults', () => {
  it('копирует заметку вместе с вложениями и не перезаписывает файлы', async () => {
    const owner = await registerUser(app);
    const sourceOrg = await createOrganization(owner, 'Копирование: источник');
    const targetOrg = await createOrganization(owner, 'Копирование: приёмник');
    const source = await createVault(owner, sourceOrg.id, 'Источник');
    const target = await createVault(owner, targetOrg.id, 'Приёмник');

    const attachment = await uploadAttachment(owner, source.id, 'схема.png', Buffer.from('diagram'));

    const sourceNote = await createNote(owner, source.id, {
      title: 'Схема',
      body: `# Схема\n\n![схема](${attachment.path})\n`,
    });

    const response = await owner.request('POST', `/vaults/${source.id}/note/copy`, {
      path: sourceNote.path,
      targetVaultId: target.id,
    });
    expect(response.statusCode).toBe(201);
    const copied = owner.json(response);
    expect(copied).toMatchObject({
      sourcePath: sourceNote.path,
      copiedAttachments: 1,
      note: { path: sourceNote.path },
    });
    expect(copied.commit.sha).toMatch(/^[0-9a-f]{40}$/);
    expect(await noteContent(owner, target.id, sourceNote.path)).toContain(attachment.path);

    const copiedFile = await owner.request(
      'GET',
      `/vaults/${target.id}/raw?path=${encodeURIComponent(attachment.path)}`,
    );
    expect(copiedFile.statusCode).toBe(200);
    expect(copiedFile.body).toBe('diagram');

    const again = await owner.request('POST', `/vaults/${source.id}/note/copy`, {
      path: sourceNote.path,
      targetVaultId: target.id,
    });
    expect(again.statusCode).toBe(201);
    expect(owner.json(again).note.path).toBe('Схема 2.md');
    expect(owner.json(again).copiedAttachments).toBe(0);

    const missing = await owner.request('POST', `/vaults/${source.id}/note/copy`, {
      path: 'Нет-такой.md',
      targetVaultId: target.id,
    });
    expect(missing.statusCode).toBe(404);
    expect(owner.json(missing).code).toBe('not_found');

    const notMarkdown = await owner.request('POST', `/vaults/${source.id}/note/copy`, {
      path: 'картинка.png',
      targetVaultId: target.id,
    });
    expect(notMarkdown.statusCode).toBe(400);
    expect(owner.json(notMarkdown).code).toBe('not_markdown');

    const sameVault = await owner.request('POST', `/vaults/${source.id}/note/copy`, {
      path: sourceNote.path,
      targetVaultId: source.id,
    });
    expect(sameVault.statusCode).toBe(400);
    expect(owner.json(sameVault).code).toBe('same_vault');

    const personal = await createVault(owner, owner.personalWorkspaceId, 'Личный приёмник');
    const toPersonal = await owner.request('POST', `/vaults/${source.id}/note/copy`, {
      path: sourceNote.path,
      targetVaultId: personal.id,
    });
    expect(toPersonal.statusCode).toBe(400);
    expect(owner.json(toPersonal).code).toBe('target_not_organization');
  });

  it('копирует папку целиком и сохраняет вложенные файлы', async () => {
    const owner = await registerUser(app);
    const sourceOrg = await createOrganization(owner, 'Копирование папки: источник');
    const targetOrg = await createOrganization(owner, 'Копирование папки: приёмник');
    const source = await createVault(owner, sourceOrg.id);
    const target = await createVault(owner, targetOrg.id);

    const attachment = await uploadAttachment(owner, source.id, 'макет.png', Buffer.from('layout'));
    await createNote(owner, source.id, {
      title: 'План',
      path: 'Проект/План.md',
      body: `# План\n\n![макет](${attachment.path})\n`,
    });
    await createNote(owner, source.id, {
      title: 'Задачи',
      path: 'Проект/Спринт/Задачи.md',
      body: '# Задачи\n\n- одна\n',
    });

    const response = await owner.request('POST', `/vaults/${source.id}/folder/copy`, {
      path: 'Проект',
      targetVaultId: target.id,
      targetPath: 'Архив',
    });
    expect(response.statusCode).toBe(201);
    expect(owner.json(response)).toMatchObject({
      path: 'Архив',
      files: 2,
      attachments: 1,
    });

    expect(await noteContent(owner, target.id, 'Архив/План.md')).toContain(attachment.path);
    expect(await noteContent(owner, target.id, 'Архив/Спринт/Задачи.md')).toContain('одна');

    const copiedAttachment = await owner.request(
      'GET',
      `/vaults/${target.id}/raw?path=${encodeURIComponent(attachment.path)}`,
    );
    expect(copiedAttachment.statusCode).toBe(200);
    expect(copiedAttachment.body).toBe('layout');

    const again = await owner.request('POST', `/vaults/${source.id}/folder/copy`, {
      path: 'Проект',
      targetVaultId: target.id,
      targetPath: 'Архив',
    });
    expect(again.statusCode).toBe(201);
    expect(owner.json(again).path).toBe('Архив 2');

    const missing = await owner.request('POST', `/vaults/${source.id}/folder/copy`, {
      path: 'Нет-такой',
      targetVaultId: target.id,
    });
    expect(missing.statusCode).toBe(404);
    expect(owner.json(missing).code).toBe('folder_not_found');

    const sameVault = await owner.request('POST', `/vaults/${source.id}/folder/copy`, {
      path: 'Проект',
      targetVaultId: source.id,
    });
    expect(sameVault.statusCode).toBe(400);
    expect(owner.json(sameVault).code).toBe('same_vault');
  });

  it('требует права редактора в приёмнике и доступа к источнику', async () => {
    const owner = await registerUser(app);
    const sourceOrg = await createOrganization(owner, 'Права копирования: источник');
    const targetOrg = await createOrganization(owner, 'Права копирования: приёмник');
    const source = await createVault(owner, sourceOrg.id);
    const target = await createVault(owner, targetOrg.id);
    const sourceNote = await createNote(owner, source.id, { title: 'Общая' });

    const viewer = await registerUser(app);
    for (const organization of [sourceOrg, targetOrg]) {
      await acceptInvitation(
        viewer,
        (await inviteMember(owner, organization.id, 'viewer')).token,
      );
    }

    const denied = await viewer.request('POST', `/vaults/${source.id}/note/copy`, {
      path: sourceNote.path,
      targetVaultId: target.id,
    });
    expect(denied.statusCode).toBe(403);
    expect(viewer.json(denied).code).toBe('forbidden');

    await owner.request('PUT', `/vaults/${source.id}/access`, {
      accessMode: 'restricted',
      members: [{ userId: owner.userId, role: 'admin' }],
    });

    const hidden = await viewer.request('POST', `/vaults/${source.id}/note/copy`, {
      path: sourceNote.path,
      targetVaultId: target.id,
    });
    expect(hidden.statusCode).toBe(404);
    expect(viewer.json(hidden).code).toBe('vault_not_found');
  });
});
