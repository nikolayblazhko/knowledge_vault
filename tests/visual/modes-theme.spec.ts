import { expect, test } from '@playwright/test';
import {
  CREDENTIALS_MISSING,
  email,
  ensureWorkspaceShell,
  login,
  openFirstNote,
  password,
} from './helpers';

test.skip(!email || !password, CREDENTIALS_MISSING);

test('switches between reading, live and source modes', async ({ page }) => {
  await login(page);
  const opened = await openFirstNote(page);
  test.skip(!opened, 'The test vault has no notes');

  const modeSwitch = page.locator('.mode-switch');
  const reading = modeSwitch.getByRole('button', { name: 'Чтение' });
  const live = modeSwitch.getByRole('button', { name: 'Live' });
  const source = modeSwitch.getByRole('button', { name: 'Код' });

  await expect(reading).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('article.markdown')).toBeVisible();
  await expect(page.locator('.cm-editor')).toHaveCount(0);

  await live.click();
  await expect(live).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.cm-editor')).toBeVisible();
  await expect(page.locator('article.markdown')).toHaveCount(0);

  await source.click();
  await expect(source).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.cm-editor')).toBeVisible();

  await reading.click();
  await expect(page.locator('article.markdown')).toBeVisible();
});

test('previews the theme without persisting it', async ({ page }) => {
  await login(page);
  await ensureWorkspaceShell(page);
  const before = await page.evaluate(() => document.documentElement.dataset.theme);

  await page.keyboard.press('Control+,');
  const dialog = page.locator('.modal.settings');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Внешний вид' }).click();
  await dialog.getByRole('button', { name: 'Тёмная' }).click();

  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe(before);
});
