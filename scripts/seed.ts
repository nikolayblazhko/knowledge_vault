/**
 * Deterministic seed for the e2e suite.
 *
 * Creates (or reuses) a user, an organization, a local vault and a fixed set
 * of notes, then prints a JSON manifest with the slugs, ids and paths the
 * Playwright specs need for deep links.
 *
 * Environment:
 *   VAULT_BASE_URL      default http://127.0.0.1:8080
 *   VAULT_TEST_EMAIL    default e2e@vault.local
 *   VAULT_TEST_PASSWORD default secret123
 *   VAULT_TEST_NAME     default E2E Пользователь
 */
const BASE_URL = (process.env.VAULT_BASE_URL ?? 'http://127.0.0.1:8080').replace(/\/+$/, '');
const EMAIL = (process.env.VAULT_TEST_EMAIL ?? 'e2e@vault.local').toLowerCase();
const PASSWORD = process.env.VAULT_TEST_PASSWORD ?? 'secret123';
const NAME = process.env.VAULT_TEST_NAME ?? 'E2E Пользователь';

const ORGANIZATION_NAME = 'E2E Организация';
const VAULT_NAME = 'E2E Vault';

// 1x1 transparent PNG: stable bytes so reruns upload the same picture.
const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

type Json = Record<string, any>;
type Workspace = { id: string; name: string; slug: string; kind: string; role: string };
type Vault = { id: string; name: string; workspaceId: string };

let cookie = '';

class SeedError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
  }
}

async function call(
  method: string,
  path: string,
  init: { json?: unknown; form?: FormData } = {},
): Promise<{ status: number; data: Json }> {
  const headers: Record<string, string> = {};
  if (cookie) headers.cookie = cookie;
  let body: BodyInit | undefined;
  if (init.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(init.json);
  } else if (init.form) {
    body = init.form;
  }

  const response = await fetch(`${BASE_URL}/api${path}`, { method, headers, body });
  const setCookie = response.headers.getSetCookie()[0];
  if (setCookie) cookie = setCookie.split(';')[0];

  const text = await response.text();
  const data = (text ? JSON.parse(text) : {}) as Json;
  if (!response.ok) {
    throw new SeedError(
      `${method} ${path} → ${response.status}: ${data.error ?? text}`,
      response.status,
      String(data.code ?? 'unknown'),
    );
  }
  return { status: response.status, data };
}

async function authenticate(): Promise<void> {
  try {
    await call('POST', '/auth/register', {
      json: { email: EMAIL, password: PASSWORD, name: NAME },
    });
    return;
  } catch (error) {
    if (!(error instanceof SeedError) || error.code !== 'email_taken') throw error;
  }
  try {
    await call('POST', '/auth/login', { json: { email: EMAIL, password: PASSWORD } });
  } catch (error) {
    if (error instanceof SeedError && error.status === 401) {
      throw new Error(
        `Не удалось войти как ${EMAIL}: пароль не совпадает. ` +
          'Задайте VAULT_TEST_PASSWORD или используйте чистую базу.',
      );
    }
    throw error;
  }
}

async function ensureOrganization(): Promise<Workspace> {
  const me = await call('GET', '/me');
  const existing = (me.data.workspaces as Workspace[]).find(
    (workspace) => workspace.kind === 'organization',
  );
  if (existing) return existing;
  const created = await call('POST', '/workspaces', { json: { name: ORGANIZATION_NAME } });
  return created.data.workspace as Workspace;
}

async function ensureVault(workspace: Workspace): Promise<Vault> {
  const list = await call('GET', `/vaults?workspaceId=${workspace.id}`);
  const existing = (list.data.vaults as Vault[]).find((vault) => vault.name === VAULT_NAME);
  if (existing) return existing;
  const created = await call('POST', '/vaults', {
    json: { name: VAULT_NAME, workspaceId: workspace.id, create: true },
  });
  return created.data.vault as Vault;
}

type NoteSeed = { path: string; title: string; body: (attachmentPath?: string) => string };

const NOTES: NoteSeed[] = [
  {
    path: 'overview.md',
    title: 'Обзор',
    body: () =>
      [
        '# Обзор',
        '',
        'Это детерминированный набор данных для e2e. Он проверяет [вложенную заметку](guides/getting-started.md).',
        '',
        '## Чек-лист',
        '',
        '- [x] Создать пользователя',
        '- [ ] Пройти сценарий в браузере',
        '',
        '| Экран | Проверка |',
        '| --- | --- |',
        '| Главная | Дерево заметок |',
        '| Заметка | Редактор и предпросмотр |',
        '',
        '> Цитата для проверки типографики.',
      ].join('\n'),
  },
  {
    path: 'guides/getting-started.md',
    title: 'Начало работы',
    body: () =>
      [
        '# Начало работы',
        '',
        '1. Откройте заметку.',
        '2. Переключите режим редактора.',
        '3. Вернитесь назад — маршрут должен сохраниться.',
        '',
        '```ts',
        "const answer: number = 42;",
        '```',
        '',
        'Вернуться к [обзору](../overview.md).',
      ].join('\n'),
  },
  {
    path: 'guides/deep/nested.md',
    title: 'Глубокая вложенность',
    body: () => '# Глубокая вложенность\n\nТри уровня папок для проверки дерева.\n',
  },
  {
    path: 'Очень длинное название заметки для проверки переноса заголовка в дереве.md',
    title: 'Очень длинное название заметки для проверки переноса заголовка в дереве и на странице',
    body: () => '# Длинный заголовок\n\nПроверяем обрезку и переносы.\n',
  },
  {
    path: 'showcase.md',
    title: 'Витрина форматирования',
    body: (attachmentPath) =>
      [
        '# Витрина',
        '',
        attachmentPath ? `![Пиксель](${attachmentPath})` : 'Без картинки.',
        '',
        '- список',
        '- ещё пункт',
        '',
        '`inline code` и **жирный** текст.',
      ].join('\n'),
  },
];

async function noteExists(vault: Vault, notePath: string): Promise<string | null> {
  try {
    const response = await call(
      'GET',
      `/vaults/${vault.id}/note?path=${encodeURIComponent(notePath)}`,
    );
    return String(response.data.note?.content ?? '');
  } catch (error) {
    if (error instanceof SeedError && error.status === 404) return null;
    throw error;
  }
}

async function uploadAttachment(vault: Vault): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([PIXEL_PNG], { type: 'image/png' }), 'pixel.png');
  const response = await call('POST', `/vaults/${vault.id}/attachment`, { form });
  return String(response.data.path);
}

async function seedNotes(vault: Vault): Promise<Array<{ path: string; title: string }>> {
  const manifest: Array<{ path: string; title: string }> = [];
  let attachmentPath: string | undefined;

  for (const note of NOTES) {
    const existing = await noteExists(vault, note.path);
    if (existing !== null) {
      manifest.push({ path: note.path, title: note.title });
      continue;
    }

    if (note.path === 'showcase.md') {
      attachmentPath = await uploadAttachment(vault);
    }
    await call('POST', `/vaults/${vault.id}/note`, {
      json: { title: note.title, path: note.path, body: note.body(attachmentPath) },
    });
    manifest.push({ path: note.path, title: note.title });
  }
  return manifest;
}

async function main(): Promise<void> {
  await authenticate();
  const workspace = await ensureOrganization();
  const vault = await ensureVault(workspace);
  const notes = await seedNotes(vault);

  console.log(
    JSON.stringify(
      {
        baseUrl: BASE_URL,
        email: EMAIL,
        password: PASSWORD,
        workspace: { id: workspace.id, slug: workspace.slug, name: workspace.name },
        vault: { id: vault.id, name: vault.name },
        notes,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
