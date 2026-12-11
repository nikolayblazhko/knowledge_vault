import { expect, test } from '@playwright/test';
import { CREDENTIALS_MISSING, email, ensureWorkspaceShell, login, password } from './helpers';

test.skip(!email || !password, CREDENTIALS_MISSING);

test('invitation form sends the link by email and explains missing mail setup', async ({ page }) => {
  await login(page);
  await ensureWorkspaceShell(page);

  await page.locator('.avatar').click();
  await page.getByRole('menuitem', { name: 'Пространства и организации' }).click();
  await page.getByRole('button', { name: 'Администрирование организации' }).click();
  await expect(page.locator('.org-admin-page')).toBeVisible();

  await page.getByRole('button', { name: 'Пригласить' }).click();
  await expect(page.locator('.admin-rail-btn', { hasText: 'Участники' })).toHaveAttribute('aria-current', 'page');

  const inviteRow = page.locator('.members-invite-row');
  const emailInput = page.getByLabel('Почта приглашаемого');
  const inviteButton = inviteRow.getByRole('button', { name: 'Создать ссылку' });
  await expect(emailInput).toBeVisible();
  await expect(inviteButton).toBeVisible();

  await emailInput.fill('invitee@example.com');
  const sendButton = inviteRow.getByRole('button', { name: 'Пригласить' });
  await expect(sendButton).toBeVisible();

  await page.route('**/api/workspaces/*/invitations', (route) => {
    if (route.request().method() !== 'POST') {
      return route.fulfill({ status: 200, json: { invitations: [] } });
    }
    return route.fulfill({
      status: 201,
      json: {
        token: 'visual-invite-token',
        role: 'editor',
        expiresAt: '2026-12-16T12:00:00.000Z',
        path: '/invite/visual-invite-token',
        email: 'invitee@example.com',
        mail: { sent: false, reason: 'not_configured' },
      },
    });
  });

  await sendButton.click();

  await expect(
    page.getByText('Почта не настроена — передайте ссылку вручную.'),
  ).toBeVisible();
  await expect(page.getByLabel('Ссылка-приглашение')).toHaveValue(
    `${new URL(page.url()).origin}/invite/visual-invite-token`,
  );
  await expect(emailInput).toHaveValue('');
});
