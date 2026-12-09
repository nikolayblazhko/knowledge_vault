import { expect, test } from '@playwright/test';
import { CREDENTIALS_MISSING, email, login, password } from './helpers';

test.skip(!email || !password, CREDENTIALS_MISSING);

function todayInMoscow(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow' }).format(new Date());
}

test('audit journal lists and filters system events', async ({ page }) => {
  await login(page);
  const me = await page.request.get('/api/me');
  const session = (await me.json()) as { user?: { isSystemAdmin?: boolean; email?: string } };
  test.skip(!session.user?.isSystemAdmin, 'Set VAULT_TEST_EMAIL to a system administrator account');

  const name = `Аудит UI ${Date.now()}`;
  const created = await page.request.post('/api/workspaces', { data: { name } });
  expect(created.status()).toBe(201);
  const workspaceId = ((await created.json()) as { workspace: { id: string } }).workspace.id;
  const today = todayInMoscow();

  try {
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Администрирование системы' })).toBeVisible();

    // Audit lives in «Сервисы»; the «Версия системы» group keeps its name.
    const labels = await page.locator('.admin-rail-label').allTextContents();
    expect(labels).toEqual(['Обзор', 'Сервисы', 'Версия системы']);

    await page.getByRole('button', { name: 'Аудит', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Аудит' })).toBeVisible();
    await expect(page.locator('.audit-empty')).toHaveCount(0);

    const requested = page.waitForRequest((request) => request.url().includes('/api/admin/audit'));
    await page.getByLabel('Поиск').fill(name);
    await page.getByLabel('Категория').selectOption('workspace');
    await page.getByLabel('С даты').fill(today);
    await page.getByLabel('По дату').fill(today);
    await page.getByRole('button', { name: 'Найти' }).click();

    const url = new URL((await requested).url());
    expect(url.searchParams.get('search')).toBe(name);
    expect(url.searchParams.get('action')).toBe('workspace');
    expect(url.searchParams.get('from')).toBe(today);
    expect(url.searchParams.get('to')).toBe(today);
    expect(url.searchParams.get('limit')).toBe('30');

    const row = page.locator('.audit-row').first();
    await expect(row).toBeVisible();
    await expect(row.locator('.audit-chip')).toHaveText('Создание организации');
    await expect(row.locator('.audit-entity')).toHaveText(name);
    if (session.user?.email) {
      await expect(row.locator('.audit-actor small')).toHaveText(session.user.email);
    }

    // Details expand in place and expose the sanitized meta payload.
    await row.locator('.audit-row-head').click();
    await expect(row.locator('.audit-meta')).toContainText(name);
    await expect(row.locator('.audit-meta')).not.toContainText('[скрыто]');
    await row.locator('.audit-row-head').click();
    await expect(row.locator('.audit-meta')).toHaveCount(0);

    // Unknown search yields the empty state instead of a stale list.
    await page.getByLabel('Поиск').fill(`${name} нет такого`);
    await page.getByRole('button', { name: 'Найти' }).click();
    await expect(page.locator('.audit-empty')).toBeVisible();
    await expect(page.locator('.audit-row')).toHaveCount(0);

    // Reset drops all filters and brings the journal back.
    await page.getByRole('button', { name: 'Сбросить' }).click();
    await expect(page.locator('.audit-row').first()).toBeVisible();
    await expect(page.getByLabel('Поиск')).toHaveValue('');
  } finally {
    await page.request.delete(`/api/workspaces/${workspaceId}`);
  }
});
