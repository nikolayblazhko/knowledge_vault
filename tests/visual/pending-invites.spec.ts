import { expect, test } from '@playwright/test';
import type { Route } from '@playwright/test';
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
  let resendCalls = 0;

  // Каждой организации, где пользователь администратор, сервер отдаёт два
  // ожидающих приглашения — из этого счётчика рисуется бейдж в списке.
  const patchSession = async (route: Route) => {
    const response = await route.fetch();
    const payload = (await response.json()) as {
      workspaces?: Array<Record<string, unknown>>;
    };
    const spaces = Array.isArray(payload.workspaces) ? payload.workspaces : [];
    payload.workspaces = spaces.map((space) => {
      const managed = space.role === 'owner' || space.role === 'admin';
      return space.kind === 'organization' && managed
        ? { ...space, pendingInvitations: 2 }
        : space;
    });
    await route.fulfill({ response, json: payload });
  };
  await page.route('**/api/me', patchSession);
  await page.route('**/api/auth/login', patchSession);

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
      return route.fulfill({
        json: {
          invitations: pending
            .filter((item) => !revoked.includes(item.id))
            .map((item) =>
              resendCalls > 0 && item.id === pending[0].id
                ? { ...item, expiresAt: '2026-03-15T09:00:00.000Z' }
                : item,
            ),
        },
      });
    }
    if (method === 'POST' && request.url().endsWith('/resend')) {
      resendCalls += 1;
      return route.fulfill({
        json: {
          token: 'resent-token',
          path: '/invite/resent-token',
          role: 'editor',
          expiresAt: '2026-03-15T09:00:00.000Z',
          email: 'pending.one@example.com',
          mail: { sent: false, reason: 'not_configured' },
        },
      });
    }
    if (method === 'DELETE') {
      const id = request.url().split('/').pop() ?? '';
      revoked.push(id);
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ status: 200, json: {} });
  });

  await login(page);
  await ensureWorkspaceShell(page);

  await page.locator('.avatar').click();
  await page.getByRole('menuitem', { name: 'Пространства и организации' }).click();

  // Бейдж ожидающих приглашений есть только у организаций с правами админа.
  const orgBadges = page.locator('.org-pending-badge');
  await expect(orgBadges.first()).toBeVisible();
  await expect(orgBadges.first()).toHaveText('2');
  await expect(orgBadges.first()).toHaveAttribute(
    'title',
    '2 приглашения ожидают ответа',
  );
  const personalRow = page
    .locator('.org-list-row')
    .filter({ has: page.locator('.org-list-icon.personal') });
  await expect(personalRow.locator('.org-pending-badge')).toHaveCount(0);

  const badgeBox = await orgBadges.first().boundingBox();
  const rowBox = await page
    .locator('.org-list-row')
    .filter({ has: page.locator('.org-pending-badge') })
    .first()
    .boundingBox();
  expect(badgeBox && rowBox).toBeTruthy();
  expect(badgeBox!.x + badgeBox!.width).toBeLessThanOrEqual(rowBox!.x + rowBox!.width + 0.5);
  expect(badgeBox!.height).toBeGreaterThan(14);

  await page.getByRole('button', { name: 'Администрирование организации' }).click();
  await expect(page.locator('.org-admin-page')).toBeVisible();

  // Ожидающие приглашения видны ещё до открытия раздела: в сводке и на рельсе.
  const invitesMetric = page.locator('.admin-metric').filter({ hasText: 'приглашени' });
  await expect(invitesMetric).toContainText('2');
  const attention = page.locator('.admin-attention');
  await expect(attention).toHaveAttribute('title', '2 приглашения ожидают ответа');
  await expect(attention).toContainText('2');
  const membersTab = page.locator('.admin-rail-btn', { hasText: 'Участники' });
  const pendingDot = membersTab.locator('.admin-rail-status');
  await expect(pendingDot).toHaveAttribute('title', '2 приглашения ожидают ответа');
  const dotBox = await pendingDot.boundingBox();
  expect(dotBox!.width).toBeGreaterThanOrEqual(5);
  expect(dotBox!.height).toBeGreaterThanOrEqual(5);
  const dotColor = await pendingDot.evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(dotColor).not.toBe('rgba(0, 0, 0, 0)');

  await membersTab.click();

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

  // Повторная отправка доступна только у приглашений с адресом почты.
  const resendButton = rows
    .first()
    .getByRole('button', { name: 'Отправить приглашение повторно для pending.one@example.com' });
  await expect(resendButton).toBeVisible();
  await expect(section.locator('.pending-invite-resend')).toHaveCount(1);
  await expect(rows.nth(1).locator('.pending-invite-resend')).toHaveCount(0);

  await resendButton.click();

  // Ссылка ротируется и сразу доступна для копирования, даже без настроенной почты.
  await expect(page.getByLabel('Ссылка-приглашение')).toHaveValue(
    /\/invite\/resent-token$/,
  );
  await expect(page.locator('.members-link')).toContainText('Почта не настроена');
  await expect(rows.first().locator('.pending-invite-sent')).toContainText(
    'отправлено повторно',
  );
  await expect(resendButton).toBeEnabled();
  expect(resendCalls).toBe(1);

  const sentColor = await rows
    .first()
    .locator('.pending-invite-sent')
    .evaluate((element) => getComputedStyle(element).color);
  expect(sentColor).toBe('rgb(52, 211, 153)');

  await rows.first().getByRole('button', { name: 'Отозвать приглашение для pending.one@example.com' }).click();

  await expect(rows).toHaveCount(1);
  await expect(section).not.toContainText('pending.one@example.com');
  await expect(pendingDot).toHaveAttribute('title', '1 приглашение ожидает ответа');
  expect(revoked).toHaveLength(1);
  expect(revoked[0]).toBe('11111111-1111-4111-8111-111111111111');

  // Отзыв обновляет счётчик и в списке организаций — без перезагрузки страницы.
  await page.getByRole('button', { name: '← Назад' }).click();
  await page.locator('.avatar').click();
  await page.getByRole('menuitem', { name: 'Пространства и организации' }).click();
  await expect(page.locator('.org-pending-badge', { hasText: '1' })).toHaveCount(1);
});
