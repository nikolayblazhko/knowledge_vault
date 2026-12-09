import { expect, test, type Page } from '@playwright/test';
import { ensureWorkspaceShell } from './helpers';

const email = process.env.VAULT_TEST_EMAIL;
const password = process.env.VAULT_TEST_PASSWORD;

test.skip(!email || !password, 'Set VAULT_TEST_EMAIL and VAULT_TEST_PASSWORD');

async function login(page: Page) {
  await page.goto('/');
  await page.locator('input[type="email"]').fill(email!);
  await page.locator('input[type="password"]').fill(password!);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.locator('.app, .empty-workspace')).toBeVisible({ timeout: 15_000 });
  await ensureWorkspaceShell(page);
  await page.waitForTimeout(300);
}

async function openTreeNote(page: Page, index: number): Promise<string | null> {
  const notes = page.locator('.tree-row.file[data-tree-path$=".md"]');
  if ((await notes.count()) <= index) return null;
  const note = notes.nth(index);
  const path = await note.getAttribute('data-tree-path');
  await note.click();
  await expect(page.locator('.note-meta')).toBeVisible();
  return path;
}

test('note deep link survives a reload', async ({ page }) => {
  await login(page);
  const path = await openTreeNote(page, 0);
  test.skip(!path, 'The test vault has no notes');

  const url = page.url();
  expect(url).toMatch(/\/o\/[^/]+\/[^/]+\/n\/.+/);
  expect(decodeURIComponent(url)).toContain(path!);

  await page.reload();
  await expect(page.locator('.note-meta')).toBeVisible({ timeout: 15_000 });
  expect(page.url()).toBe(url);
});

test('back and forward walk through opened notes', async ({ page }) => {
  await login(page);
  const first = await openTreeNote(page, 0);
  test.skip(!first, 'The test vault has no notes');
  const second = await openTreeNote(page, 1);
  test.skip(!second, 'The test vault needs at least two root notes');

  const secondUrl = page.url();
  await page.goBack();
  await expect(page.locator('.note-meta')).toBeVisible();
  expect(decodeURIComponent(page.url())).toContain(first!);

  await page.goForward();
  await expect(page.locator('.note-meta')).toBeVisible();
  expect(page.url()).toBe(secondUrl);
});

test('closing note tabs keeps the address in sync', async ({ page }) => {
  await login(page);
  const first = await openTreeNote(page, 0);
  test.skip(!first, 'The test vault has no notes');
  const second = await openTreeNote(page, 1);
  test.skip(!second, 'The test vault needs at least two root notes');
  const third = await openTreeNote(page, 2);
  test.skip(!third, 'The test vault needs at least three root notes');
  await expect(page.locator('.tab')).toHaveCount(3);

  await page.locator('.tab.active .tab-close').click();
  await expect(page.locator('.tab')).toHaveCount(2);
  await expect.poll(() => decodeURIComponent(page.url())).toContain(second!);

  // One note left: the strip hides itself, but the URL must follow.
  await page.locator('.tab.active .tab-close').click();
  await expect(page.locator('.tab')).toHaveCount(0);
  await expect.poll(() => decodeURIComponent(page.url())).toContain(first!);

  await openTreeNote(page, 1);
  await expect(page.locator('.tab')).toHaveCount(2);
  await page.locator('.tab.active').click({ button: 'right' });
  await page.getByRole('button', { name: 'Закрыть все' }).click();
  await expect(page.locator('.tab')).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
});

test('foreign deep link shows the access screen', async ({ page }) => {
  await login(page);
  await page.goto('/o/no-such-workspace/00000000-0000-0000-0000-000000000000/n/missing.md');
  await expect(page.locator('.access-denied-card')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.access-denied-card h1')).toHaveText('Нет доступа');

  await page.getByRole('button', { name: 'На главную' }).click();
  await expect(page.locator('.app, .empty-workspace')).toBeVisible({ timeout: 15_000 });
  expect(new URL(page.url()).pathname).toBe('/');
});

test('note menu copies a shareable link', async ({ page, baseURL }) => {
  const context = page.context();
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: baseURL ?? 'http://127.0.0.1:8080',
  });
  await login(page);
  const path = await openTreeNote(page, 0);
  test.skip(!path, 'The test vault has no notes');

  await page.locator('.note-more button').click();
  await page.getByRole('button', { name: 'Скопировать ссылку' }).click();

  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard).toMatch(/\/o\/[^/]+\/[^/]+\/n\/.+/);
  expect(decodeURIComponent(clipboard)).toContain(path!);
});
