import { expect, test } from '@playwright/test';
import { CREDENTIALS_MISSING, email, ensureWorkspaceShell, login, password } from './helpers';

test.skip(!email || !password, CREDENTIALS_MISSING);

type AdminUser = {
  id: string;
  name: string;
  email: string;
  isSystemAdmin: boolean;
  workspaces: number;
  createdAt: string;
};

test('system administrator creates a user by hand', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);

  for (const pattern of ['**/api/auth/login', '**/api/me']) {
    await page.route(pattern, async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      if (body?.user) body.user.isSystemAdmin = true;
      await route.fulfill({ response, json: body });
    });
  }

  await page.route('**/api/admin/overview', (route) =>
    route.fulfill({ json: { organizations: 0, users: 1, vaults: 0, notes: 0, personal: 1 } }),
  );
  await page.route('**/api/admin/workspaces', (route) => route.fulfill({ json: { workspaces: [] } }));
  await page.route('**/api/admin/mail', (route) =>
    route.fulfill({
      json: {
        settings: {
          host: '',
          port: 587,
          secure: false,
          username: '',
          fromName: 'Vault',
          fromAddress: '',
          hasPassword: false,
          updatedAt: null,
        },
      },
    }),
  );
  await page.route('**/api/admin/backup', (route) =>
    route.fulfill({
      json: {
        backups: [],
        maintenance: { active: false, reason: '' },
        schedule: { enabled: false, time: '03:30', timezone: 'Europe/Moscow', retentionDays: 14 },
        lastRun: null,
        nextRunAt: null,
      },
    }),
  );
  await page.route('**/api/version', (route) =>
    route.fulfill({ json: { version: '0.7.0-beta.1', node: '22.22.1' } }),
  );

  let users: AdminUser[] = [
    {
      id: '00000000-0000-0000-0000-000000000002',
      name: 'QA Visual',
      email: email!,
      isSystemAdmin: true,
      workspaces: 1,
      createdAt: new Date().toISOString(),
    },
  ];
  const created: { name: string; email: string; password: string; isSystemAdmin?: boolean }[] = [];

  await page.route('**/api/admin/users', async (route) => {
    if (route.request().method() === 'POST') {
      const payload = route.request().postDataJSON() as {
        name: string;
        email: string;
        password: string;
        isSystemAdmin?: boolean;
      };
      created.push(payload);
      if (users.some((user) => user.email === payload.email)) {
        return route.fulfill({
          status: 409,
          json: { error: 'Пользователь с таким email уже существует', code: 'email_taken' },
        });
      }
      const user: AdminUser = {
        id: '00000000-0000-0000-0000-000000000003',
        name: payload.name,
        email: payload.email,
        isSystemAdmin: payload.isSystemAdmin ?? false,
        workspaces: 1,
        createdAt: new Date().toISOString(),
      };
      users = [user, ...users];
      return route.fulfill({ status: 201, json: { user } });
    }
    return route.fulfill({ json: { users } });
  });

  await login(page);
  await ensureWorkspaceShell(page);

  await page.locator('.avatar').click();
  await page.getByRole('menuitem', { name: 'Администрирование системы' }).click();
  await expect(page.locator('.admin-page')).toBeVisible();

  const rail = page.locator('.admin-rail');
  await rail.getByRole('button', { name: /Пользователи/ }).click();
  await expect(page.locator('.admin-section-head h2')).toHaveText('Пользователи');

  // Collapsed by default: the list stays the primary content.
  const panel = page.locator('.system-create');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.system-create-form')).toHaveCount(0);
  const openButton = panel.getByRole('button', { name: 'Создать пользователя' });
  await expect(openButton).toBeVisible();

  await openButton.click();
  const form = panel.locator('.system-create-form');
  await expect(form).toBeVisible();
  await expect(form.locator('.field').filter({ hasText: 'Имя' })).toBeVisible();
  await expect(form.locator('.field').filter({ hasText: 'Email' })).toBeVisible();

  // The panel must stay inside the content column without horizontal overflow.
  const contentBox = await page.locator('.admin-content').boundingBox();
  const panelBox = await panel.boundingBox();
  expect(panelBox!.width).toBeGreaterThan(200);
  expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(contentBox!.x + contentBox!.width + 1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  // Generated password is revealed for copying.
  await form.getByRole('button', { name: 'Сгенерировать' }).click();
  const passwordInput = form.locator('.system-create-password input');
  await expect(passwordInput).toHaveAttribute('type', 'text');
  const generated = await passwordInput.inputValue();
  expect(generated).toHaveLength(16);
  expect(generated).toMatch(/^[A-Za-z0-9]+$/);

  await panel.getByLabel('Имя').fill('Иван Петров');
  await panel.getByLabel('Email').fill('ivan.petrov@example.com');
  await panel.getByLabel(/Администратор Vault/).check();
  await panel.getByRole('button', { name: 'Создать пользователя' }).click();

  const result = panel.locator('.system-create-result');
  await expect(result).toBeVisible();
  await expect(result).toContainText('Пользователь создан');
  await expect(result.locator('code').first()).toHaveText('ivan.petrov@example.com');
  await expect(result.locator('code').nth(1)).toHaveText(generated);
  await expect(form).toHaveCount(0);

  // The client sends exactly the documented payload.
  expect(created).toHaveLength(1);
  expect(created[0]).toEqual({
    name: 'Иван Петров',
    email: 'ivan.petrov@example.com',
    password: generated,
    isSystemAdmin: true,
  });

  // The refreshed list shows the new account with its role chip.
  const newRow = page.locator('.system-row', { hasText: 'ivan.petrov@example.com' });
  await expect(newRow).toHaveCount(1);
  await expect(newRow).toContainText('Иван Петров');
  await expect(newRow.locator('.system-chip')).toHaveText('Администратор');

  await result.getByRole('button', { name: 'Скопировать' }).click();
  await expect(result.getByRole('button', { name: 'Скопировано' })).toBeVisible();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard).toContain('ivan.petrov@example.com');
  expect(clipboard).toContain(generated);

  await result.getByRole('button', { name: 'Скрыть' }).click();
  await expect(result).toHaveCount(0);

  // Duplicate email: error stays inside the form and the input is preserved.
  await panel.getByRole('button', { name: 'Создать пользователя' }).click();
  await panel.getByRole('button', { name: 'Создать пользователя' }).click();
  await expect(panel.locator('.form-error')).toHaveText('Укажите имя');
  expect(created).toHaveLength(1);
  await panel.getByLabel('Имя').fill('Иван Петров');
  await panel.getByLabel('Email').fill('ivan.petrov@example.com');
  await form.locator('.system-create-password input').fill('secret123');
  await panel.getByRole('button', { name: 'Создать пользователя' }).click();
  await expect(panel.locator('.form-error')).toHaveText('Пользователь с таким email уже существует');
  await expect(panel.getByLabel('Email')).toHaveValue('ivan.petrov@example.com');
  await expect(form).toBeVisible();

  await form.getByRole('button', { name: 'Отмена' }).click();
  await expect(form).toHaveCount(0);
  await expect(page.locator('.system-row')).toHaveCount(2);
});
