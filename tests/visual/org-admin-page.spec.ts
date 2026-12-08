import { expect, test } from '@playwright/test';
import { ensureWorkspaceShell } from './helpers';

const email = process.env.VAULT_TEST_EMAIL;
const password = process.env.VAULT_TEST_PASSWORD;

test.skip(!email || !password, 'Set VAULT_TEST_EMAIL and VAULT_TEST_PASSWORD');

const organization = {
  name: 'QA Organization',
  role: 'owner',
  kind: 'organization',
  vaultsCount: 1,
};

test('organization administration is a page with the mockup tabs', async ({ page }) => {
  const patchSession = async (route: Parameters<Parameters<typeof page.route>[1]>[0]) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body?.user) body.user.isSystemAdmin = false;
    // Keep the real id and slug so the workspace still resolves its vaults and
    // the shell renders with the user menu; only the labels are faked.
    const real = body?.workspaces?.find((workspace: { kind: string }) => workspace.kind === 'organization');
    if (Array.isArray(body?.workspaces) && real) {
      body.workspaces = [{ ...real, ...organization }];
    }
    await route.fulfill({ response, json: body });
  };

  await page.route('**/api/auth/login', patchSession);
  await page.route('**/api/me', patchSession);
  await page.route('**/api/workspaces/*/members', (route) =>
    route.fulfill({
      json: {
        members: [
          {
            id: '22222222-2222-2222-2222-222222222222',
            name: 'QA Visual',
            email,
            role: 'owner',
          },
        ],
      },
    }),
  );

  await page.goto('/');
  await page.locator('input[type="email"]').fill(email!);
  await page.locator('input[type="password"]').fill(password!);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.locator('.app, .empty-workspace')).toBeVisible({ timeout: 15_000 });
  await ensureWorkspaceShell(page);

  await page.locator('.avatar').click();
  await page.getByRole('button', { name: 'Пространства и организации' }).click();
  await page.getByRole('button', { name: 'Администрирование организации' }).click();

  await expect(page.locator('.org-admin-page')).toBeVisible();
  await expect(page.locator('.modal-scrim')).toHaveCount(0);
  await expect(page.locator('.admin-tabs')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Обзор' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Доступ' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Участники' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Отделы' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Настройки' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Пригласить' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Новый репозиторий' })).toBeVisible();
  await page.screenshot({ path: 'test-results/visual/08-org-admin-page.png' });
  await page.getByRole('button', { name: '← Назад' }).click();
  await expect(page.locator('.org-admin-page')).toHaveCount(0);
  await expect(page.locator('.admin-tabs')).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
});
