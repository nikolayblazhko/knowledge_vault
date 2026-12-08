import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  createNote,
  createOrganization,
  createVault,
  registerUser,
  startApp,
  type TestUser,
  type Vault,
} from './helpers.js';

let app: FastifyInstance;
let owner: TestUser;
let workspaceId: string;
let vault: Vault;
let titleNotePath: string;
let fallbackNotePath: string;
let bodyNotePath: string;
let mentionSourcePath: string;

beforeAll(async () => {
  app = await startApp();
  owner = await registerUser(app);
  const workspace = await createOrganization(owner, 'Локаль и регистр');
  workspaceId = workspace.id;
  vault = await createVault(owner, workspaceId, 'Локаль и регистр');

  titleNotePath = (
    await createNote(owner, vault.id, {
      title: 'ПРИВЕТ МИР',
      body: '# ПРИВЕТ МИР\n\nЗаголовок набран заглавными.\n',
    })
  ).path;
  fallbackNotePath = (
    await createNote(owner, vault.id, {
      title: 'ПРИВЕТСТВУЮЩИЙ МИР',
      body: '# ПРИВЕТСТВУЮЩИЙ МИР\n\nБез ключевого слова целиком.\n',
    })
  ).path;
  bodyNotePath = (
    await createNote(owner, vault.id, {
      title: 'Тело заметки',
      body: '# Тело заметки\n\nВНУТРИ ТЕКСТА ПРИВЕТ\n',
    })
  ).path;
  mentionSourcePath = (
    await createNote(owner, vault.id, {
      title: 'Источник',
      body: 'Упоминание привет мир в обычном тексте.\n',
    })
  ).path;
});

afterAll(async () => {
  await app.close();
});

async function searchPaths(vaultId: string, q: string): Promise<string[]> {
  const response = await owner.request(
    'GET',
    `/vaults/${vaultId}/search?q=${encodeURIComponent(q)}`,
  );
  expect(response.statusCode).toBe(200);
  return owner.json(response).results.map((row: { path: string }) => row.path);
}

describe('locale-independent search and mentions', () => {
  it('находит кириллицу в другом регистре через поиск по vault', async () => {
    const paths = await searchPaths(vault.id, 'привет');
    expect(paths).toContain(titleNotePath);
    expect(paths).toContain(fallbackNotePath);
    expect(paths).toContain(bodyNotePath);
  });

  it('находит кириллицу в другом регистре через поиск по workspace', async () => {
    const response = await owner.request(
      'GET',
      `/workspaces/${workspaceId}/search?q=${encodeURIComponent('привет')}`,
    );
    expect(response.statusCode).toBe(200);
    const paths = owner
      .json(response)
      .results.map((row: { path: string }) => row.path) as string[];
    expect(paths).toContain(titleNotePath);
    expect(paths).toContain(fallbackNotePath);
    expect(paths).toContain(bodyNotePath);
  });

  it('находит упоминание, если регистр заголовка и текста различается', async () => {
    const response = await owner.request(
      'GET',
      `/vaults/${vault.id}/note/links?path=${encodeURIComponent(titleNotePath)}`,
    );
    expect(response.statusCode).toBe(200);
    const paths = owner
      .json(response)
      .mentions.map((row: { path: string }) => row.path) as string[];
    expect(paths).toContain(mentionSourcePath);
  });
});
