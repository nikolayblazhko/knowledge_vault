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
  await page.waitForTimeout(300);
}

test('desktop shell baseline @pixel', async ({ page }) => {
  await login(page);
  await expect(page).toHaveScreenshot('desktop-shell.png', {
    animations: 'disabled',
    maxDiffPixelRatio: 0.02,
  });
});

test('mobile shell baseline @pixel', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 900 });
  await login(page);
  await expect(page).toHaveScreenshot('mobile-shell.png', {
    animations: 'disabled',
    maxDiffPixelRatio: 0.02,
  });
});
