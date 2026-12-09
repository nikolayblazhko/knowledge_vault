import { expect, test } from '@playwright/test';
import { CREDENTIALS_MISSING, email, login, password } from './helpers';

test.skip(!email || !password, CREDENTIALS_MISSING);

test('instance settings are editable from the admin page', async ({ page }) => {
  await login(page);
  const me = await page.request.get('/api/me');
  const session = (await me.json()) as { user?: { isSystemAdmin?: boolean } };
  test.skip(!session.user?.isSystemAdmin, 'Set VAULT_TEST_EMAIL to a system administrator account');

  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Администрирование системы' })).toBeVisible();

  await expect(page.locator('.admin-rail-label').filter({ hasText: 'Версия системы' })).toBeVisible();
  await page.getByRole('button', { name: 'Безопасность' }).click();
  await expect(page.getByRole('heading', { name: 'Безопасность' })).toBeVisible();

  const save = page.getByRole('button', { name: 'Сохранить' });
  await expect(save).toBeDisabled();

  await page.getByLabel('Домен для регистрации').fill('nodot');
  await page.getByRole('button', { name: 'Добавить' }).click();
  await expect(page.locator('.admin-field-error')).toHaveText(/Домен должен выглядеть/);

  await page.getByLabel('Домен для регистрации').fill('@Example.COM');
  await page.getByRole('button', { name: 'Добавить' }).click();
  await expect(page.locator('.admin-domain-chip')).toHaveText('@example.com');
  await expect(page.locator('.admin-field-error')).toHaveCount(0);

  await page.getByLabel('Минимальная длина пароля').fill('10');
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.locator('.admin-settings-status.ok')).toHaveText('Изменения сохранены');

  const info = await page.request.get('/api/instance');
  expect(info.ok()).toBe(true);
  const body = (await info.json()) as {
    registration: { domainHint: string | null };
    passwordMinLength: number;
  };
  expect(body.registration.domainHint).toBe('example.com');
  expect(body.passwordMinLength).toBe(10);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Администрирование системы' })).toBeVisible();
  await page.getByRole('button', { name: 'Безопасность' }).click();
  await expect(page.locator('.admin-domain-chip')).toHaveText('@example.com');
  await expect(page.getByLabel('Минимальная длина пароля')).toHaveValue('10');

  await page.getByRole('button', { name: 'Удалить домен example.com' }).click();
  await page.getByLabel('Минимальная длина пароля').fill('8');
  await expect(page.getByRole('button', { name: 'Сохранить' })).toBeEnabled();
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.locator('.admin-settings-status.ok')).toHaveText('Изменения сохранены');
  await expect(page.locator('.admin-domain-chip')).toHaveCount(0);
});
