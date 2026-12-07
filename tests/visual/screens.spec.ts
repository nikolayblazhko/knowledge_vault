import { expect, test } from '@playwright/test';

const email = process.env.VAULT_TEST_EMAIL;
const password = process.env.VAULT_TEST_PASSWORD;

test.skip(!email || !password, 'Set VAULT_TEST_EMAIL and VAULT_TEST_PASSWORD');

async function login(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.locator('input[type="email"]').fill(email!);
  await page.locator('input[type="password"]').fill(password!);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.locator('.app, .empty-workspace')).toBeVisible({ timeout: 15_000 });
}

test('captures the core desktop screens', async ({ page }) => {
  await login(page);
  await page.screenshot({ path: 'test-results/visual/01-home.png' });

  const firstNote = page.locator('.tree-row.file').first();
  if (await firstNote.count()) {
    await firstNote.click();
    await expect(page.locator('.note-meta')).toBeVisible();
    await page.screenshot({ path: 'test-results/visual/02-note.png' });

    const favorite = page.locator('.note-meta .meta-action').first();
    if (await favorite.count()) {
      await favorite.click();
      await page.screenshot({ path: 'test-results/visual/03-favorite.png' });
    }
  }

  await page.keyboard.press('Control+,');
  if (await page.locator('.modal.settings').count()) {
    await page.screenshot({ path: 'test-results/visual/04-settings.png' });
    await page.keyboard.press('Escape');
  }

  if (await firstNote.count()) {
    await firstNote.click({ button: 'right' });
    if (await page.locator('.context-menu').count()) {
      await page.screenshot({ path: 'test-results/visual/05-context-menu.png' });
    }
  }
});

test('captures mobile', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 900 });
  await login(page);
  await page.screenshot({ path: 'test-results/visual/06-mobile.png' });
});
