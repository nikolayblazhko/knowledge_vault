import { expect, test } from '@playwright/test';
import { ensureWorkspaceShell } from './helpers';

const email = process.env.VAULT_TEST_EMAIL;
const password = process.env.VAULT_TEST_PASSWORD;

test.skip(!email || !password, 'Set VAULT_TEST_EMAIL and VAULT_TEST_PASSWORD');

test('folder opens the generated table of contents', async ({ page }) => {
  const toc = {
    path: 'guides',
    title: 'Онбординг',
    description: 'Первая неделя в команде.',
    sort: 'manual',
    includeSubfolders: false,
    showDescriptions: true,
    order: ['guides/first-day.md'],
    hidden: [],
    items: [
      {
        path: 'guides/first-day.md',
        name: 'first-day.md',
        title: 'Первый день',
        description: 'Что сделать до обеда',
        updatedAt: new Date().toISOString(),
        visible: true,
        manual: true,
      },
      {
        path: 'guides/access.md',
        name: 'access.md',
        title: 'Доступы',
        description: null,
        updatedAt: null,
        visible: true,
        manual: false,
      },
    ],
  };

  await page.route('**/api/vaults/*/tree', (route) =>
    route.fulfill({
      json: {
        tree: [
          {
            name: 'guides',
            path: 'guides',
            type: 'dir',
            children: [
              { name: 'first-day', path: 'guides/first-day.md', type: 'md' },
              { name: 'access', path: 'guides/access.md', type: 'md' },
            ],
          },
        ],
      },
    }),
  );
  await page.route('**/api/vaults/*/folder-toc?*', (route) => route.fulfill({ json: { folderToc: toc } }));
  await page.route('**/api/vaults/*/folder-toc', async (route) => {
    if (route.request().method() === 'PATCH') {
      await route.fulfill({ json: { folderToc: toc } });
      return;
    }
    await route.fulfill({ json: { folderToc: toc } });
  });

  await page.goto('/');
  await page.locator('input[type="email"]').fill(email!);
  await page.locator('input[type="password"]').fill(password!);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.locator('.app, .empty-workspace')).toBeVisible({ timeout: 15_000 });
  await ensureWorkspaceShell(page);

  await page.locator('.tree-row.dir .row-name', { hasText: 'guides' }).click();
  await expect(page.locator('.folder-toc-page')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Онбординг' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Первый день/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Доступы/ })).toBeVisible();
  await expect(page.getByText('Оглавление папки')).toBeVisible();
  await page.screenshot({ path: 'test-results/visual/09-folder-toc.png' });

  await page.getByRole('button', { name: 'Сохранить' }).first().click();
  await expect(page.locator('.folder-toc-page')).toBeVisible();
});
