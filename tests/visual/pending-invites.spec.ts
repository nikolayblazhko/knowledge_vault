import { expect, test } from '@playwright/test';
import { CREDENTIALS_MISSING, email, ensureWorkspaceShell, login, password } from './helpers';

test.skip(!email || !password, CREDENTIALS_MISSING);

const pending = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    role: 'editor',
    email: 'pending.one@example.com',
    createdAt: '2026-03-01T09:00:00.000Z',
    expiresAt: '2026-03-08T09:00:00.000Z',
    createdByName: 'QA Owner',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    role: 'viewer',
    email: null,
    createdAt: '2026-03-02T09:00:00.000Z',
    expiresAt: '2026-03-09T09:00:00.000Z',
    createdByName: 'QA Owner',
  },
];

test('pending invitations are listed and can be revoked', async ({ page }) => {
  const revoked: string[] = [];

  await page.route('**/api/workspaces/*/members', (route) =>
    route.fulfill({
      json: {
        members: [
          {
            id: '33333333-3333-4333-8333-333333333333',
            name: 'QA Owner',
            email,
            role: 'owner',
          },
        ],
      },
    }),
  );
  await page.route('**/api/workspaces/*/invitations**', (route) => {
    const request = route.request();
    const method = request.method();
    if (method === 'GET') {
      return route.fulfill({ json: { invitations: pending } });
    }
    if (method === 'DELETE') {
      revoked.push(request.url());
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ status: 200, json: {} });
  });

  await login(page);
  await ensureWorkspaceShell(page);

  await page.locator('.avatar').click();
  await page.getByRole('button', { name: 'Пространства и организации' }).click();
  await page.getByRole('button', { name: 'Администрирование организации' }).click();
  await expect(page.locator('.org-admin-page')).toBeVisible();

  await page.getByRole('tab', { name: 'Участники' }).click();

  const section = page.locator('.pending-invites');
  await expect(section).toBeVisible();
  await expect(section.locator('.members-section-title')).toHaveText('Ожидают ответа');

  const rows = section.locator('.pending-invite-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('pending.one@example.com');
  await expect(rows.first()).toContainText('Редактор');
  await expect(rows.first()).toContainText('Письмо-приглашение');
  await expect(rows.nth(1)).toContainText('Без адреса');
  await expect(rows.nth(1)).toContainText('Ссылка передана вручную');
  await expect(rows.nth(1)).toContainText('Читатель');
  await expect(rows.first().locator('.member-main small')).toContainText('до ');

  await rows.first().getByRole('button', { name: 'Отозвать приглашение для pending.one@example.com' }).click();

  await expect(rows).toHaveCount(1);
  await expect(section).not.toContainText('pending.one@example.com');
  expect(revoked).toHaveLength(1);
  expect(revoked[0]).toContain('/invitations/11111111-1111-4111-8111-111111111111');
});
