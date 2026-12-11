import { expect, test } from '@playwright/test';
import { ensureWorkspaceShell } from './helpers';

const email = process.env.VAULT_TEST_EMAIL;
const password = process.env.VAULT_TEST_PASSWORD;

test.skip(!email || !password, 'Set VAULT_TEST_EMAIL and VAULT_TEST_PASSWORD');

test('system administration is a page, not a modal', async ({ page }) => {
  await page.route('**/api/auth/login', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body?.user) body.user.isSystemAdmin = true;
    await route.fulfill({ response, json: body });
  });

  await page.route('**/api/me', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body?.user) body.user.isSystemAdmin = true;
    await route.fulfill({ response, json: body });
  });

  await page.route('**/api/admin/overview', (route) =>
    route.fulfill({
      json: {
        organizations: 1,
        users: 1,
        vaults: 1,
        notes: 2,
        personal: 1,
      },
    }),
  );
  await page.route('**/api/admin/workspaces', (route) =>
    route.fulfill({
      json: {
        workspaces: [
          {
            id: '00000000-0000-0000-0000-000000000001',
            name: 'QA Organization',
            kind: 'organization',
            role: 'owner',
            members: 1,
            vaults: 1,
            notes: 2,
            createdAt: new Date().toISOString(),
          },
        ],
      },
    }),
  );
  await page.route('**/api/admin/users', (route) =>
    route.fulfill({
      json: {
        users: [
          {
            id: '00000000-0000-0000-0000-000000000002',
            name: 'QA Visual',
            email,
            isSystemAdmin: true,
            workspaces: 1,
            createdAt: new Date().toISOString(),
          },
        ],
      },
    }),
  );
  await page.route('**/api/admin/mail', async (route) => {
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    await route.fulfill({
      json: {
        settings: {
          host: body.host ?? 'smtp.example.com',
          port: body.port ?? 587,
          secure: body.secure ?? false,
          username: body.username ?? 'vault@example.com',
          fromName: body.fromName ?? 'Vault',
          fromAddress: body.fromAddress ?? 'vault@example.com',
          hasPassword: true,
          updatedAt: new Date().toISOString(),
        },
      },
    });
  });
  await page.route('**/api/admin/mail/test', (route) =>
    route.fulfill({ json: { ok: true, to: email } }),
  );

  let backups = [
    {
      name: 'vault-20250101-120000-000.tar.gz',
      size: 2048,
      createdAt: '2025-01-01T12:00:00.000Z',
    },
  ];
  await page.route('**/api/admin/backup', (route) => {
    if (route.request().method() === 'POST') {
      const backup = {
        name: 'vault-20250102-120000-000.tar.gz',
        size: 4096,
        createdAt: '2025-01-02T12:00:00.000Z',
      };
      backups = [backup, ...backups];
      return route.fulfill({ json: { backup, removed: [] } });
    }
    return route.fulfill({
      json: {
        backups,
        maintenance: { active: false, reason: '' },
        schedule: { enabled: false, time: '03:30', timezone: 'Europe/Moscow', retentionDays: 14 },
        lastRun: null,
        nextRunAt: null,
      },
    });
  });
  await page.route('**/api/admin/backup/*', (route) => {
    const name = decodeURIComponent(route.request().url().split('/').at(-1) ?? '');
    if (route.request().method() === 'DELETE' && name.endsWith('.tar.gz')) {
      backups = backups.filter((item) => item.name !== name);
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ status: 404, json: { error: 'not found' } });
  });

  await page.goto('/');
  await page.locator('input[type="email"]').fill(email!);
  await page.locator('input[type="password"]').fill(password!);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.locator('.app, .empty-workspace')).toBeVisible({ timeout: 15_000 });
  await ensureWorkspaceShell(page);

  await page.locator('.avatar').click();
  await page.getByRole('menuitem', { name: 'Администрирование системы' }).click();

  await expect(page.locator('.admin-page')).toBeVisible();
  await expect(page.locator('.modal-scrim')).toHaveCount(0);
  await expect(page.locator('.admin-tabs')).toBeVisible();
  await expect(page.getByRole('tab', { name: /Администрирование системы/ })).toBeVisible();
  await expect(page.getByRole('button', { name: '← Назад' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Новая организация' })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/visual/07-admin-page.png' });

  await page.getByRole('button', { name: 'Почта' }).click();
  await expect(page.locator('.system-settings h3')).toHaveText('Почта');
  await page.getByLabel('SMTP-сервер').fill('smtp.example.com');
  await page.getByRole('spinbutton', { name: 'Порт' }).fill('587');
  await page.getByLabel('Имя пользователя').fill('vault@example.com');
  await page.getByLabel('Адрес отправителя').fill('vault@example.com');
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByText('Настройки почты сохранены.')).toBeVisible();
  await page.getByRole('button', { name: 'Отправить тестовое письмо' }).click();
  await expect(page.getByText(`Тестовое письмо отправлено на ${email}.`)).toBeVisible();
  await page.screenshot({ path: 'test-results/visual/07-admin-mail.png' });

  await page.getByRole('button', { name: 'Резервные копии' }).click();
  await expect(page.locator('.system-settings h3').first()).toHaveText('Резервные копии');
  await expect(page.locator('.backup-list .system-row')).toHaveCount(1);
  await expect(
    page.getByRole('link', { name: 'Скачать' }),
  ).toHaveAttribute('href', '/api/admin/backup/vault-20250101-120000-000.tar.gz/download');

  await page.getByRole('button', { name: 'Создать копию' }).click();
  await expect(page.getByText(/Резервная копия создана: vault-20250102/)).toBeVisible();
  await expect(page.locator('.backup-list .system-row')).toHaveCount(2);
  await page.screenshot({ path: 'test-results/visual/07-admin-backup.png' });

  const newestRow = page.locator('.backup-list .system-row').first();
  await newestRow.getByRole('button', { name: 'Удалить' }).click();
  await page.getByRole('button', { name: 'Удалить копию' }).click();
  await expect(page.getByText('Резервная копия удалена.')).toBeVisible();
  await expect(page.locator('.backup-list .system-row')).toHaveCount(1);

  await page
    .getByLabel('Архив резервной копии')
    .setInputFiles({ name: 'vault-backup.tar.gz', mimeType: 'application/gzip', buffer: Buffer.from('test') });
  await expect(page.getByText(/vault-backup\.tar\.gz/)).toBeVisible();
  await page.getByRole('button', { name: 'Восстановить' }).click();
  const restoreDialog = page.locator('.modal');
  await expect(restoreDialog).toBeVisible();
  const restoreButton = restoreDialog.getByRole('button', { name: 'Восстановить систему' });
  await expect(restoreButton).toBeDisabled();
  await restoreDialog.getByPlaceholder('ВОССТАНОВИТЬ').fill('ВОССТАНОВИТЬ');
  await expect(restoreButton).toBeEnabled();
  await restoreDialog.getByRole('button', { name: 'Отмена' }).click();
  await expect(page.locator('.modal')).toHaveCount(0);

  await page.getByRole('button', { name: '← Назад' }).click();
  await expect(page.locator('.admin-page')).toHaveCount(0);
  await expect(page.locator('.admin-tabs')).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);

  await page.locator('.avatar').click();
  await page.getByRole('menuitem', { name: 'Администрирование системы' }).click();
  await expect(page.locator('.admin-page')).toBeVisible();

  await page.getByRole('button', { name: 'На главную' }).click();
  await expect(page.locator('.admin-page')).toHaveCount(0);
  await expect(page.locator('.admin-tabs')).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
});
