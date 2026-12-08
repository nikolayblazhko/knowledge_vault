import { expect, type Page } from '@playwright/test';

export const email = process.env.VAULT_TEST_EMAIL;
export const password = process.env.VAULT_TEST_PASSWORD;

export const CREDENTIALS_MISSING = 'Set VAULT_TEST_EMAIL and VAULT_TEST_PASSWORD';

export async function login(page: Page) {
  await page.goto('/');
  await page.locator('input[type="email"]').fill(email!);
  await page.locator('input[type="password"]').fill(password!);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.locator('.app, .empty-workspace')).toBeVisible({ timeout: 15_000 });
}

/** Selects an organization workspace when the personal one has no vaults yet. */
export async function ensureWorkspaceShell(page: Page) {
  if (await page.locator('.app').isVisible()) return;
  const select = page.locator('.workspace-select');
  if ((await select.count()) === 0) return;

  const options = await select.locator('option').evaluateAll((nodes) =>
    nodes.map((node) => ({ value: (node as HTMLOptionElement).value, label: node.textContent ?? '' })),
  );
  const organization = options.find((option) => !option.label.startsWith('Личное'));
  if (!organization) return;

  await select.selectOption(organization.value);
  await expect(page.locator('.app')).toBeVisible({ timeout: 15_000 });
}

/** Opens the first note in the sidebar tree and returns its path, or null when the tree is empty. */
export async function openFirstNote(page: Page): Promise<string | null> {
  await ensureWorkspaceShell(page);
  const firstNote = page.locator('.tree-row.file[data-tree-path$=".md"]').first();
  await firstNote.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => {});
  if ((await firstNote.count()) === 0) return null;
  await firstNote.click();
  await expect(page.locator('.note-meta')).toBeVisible();
  return page.url();
}
