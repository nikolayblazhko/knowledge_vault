import { expect, test } from '@playwright/test';
import { CREDENTIALS_MISSING, email, ensureWorkspaceShell, login, password } from './helpers';

test.skip(!email || !password, CREDENTIALS_MISSING);

const PNG_8PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAO0lEQVR4AayNwQkAIAwDY1fSVZzFGdzNneIrpfiwnxaOQrgQ65P8YUjOhbMaIuq5oOD9hcLYRERT6cQFAAD//0WNx5oAAAAGSURBVAMAeCggQbrooeEAAAAASUVORK5CYII=',
  'base64',
);

type ProfileUser = {
  id: string;
  name: string;
  email: string;
  isSystemAdmin: boolean;
  avatarUpdatedAt: string | null;
};

async function openProfile(page: import('@playwright/test').Page) {
  await page.locator('.topbar .avatar').click();
  await page.getByRole('menuitem', { name: 'Настройки профиля' }).click();
  const dialog = page.locator('.modal.settings');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.settings-avatar')).toBeVisible();
  return dialog;
}

test('profile avatar upload and removal', async ({ page }) => {
  let user: ProfileUser | null = null;
  let avatarUpdatedAt: string | null = null;
  const uploads: string[] = [];

  await page.route('**/api/auth/login', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body.user) {
      user = { ...body.user, avatarUpdatedAt };
      body.user = user;
    }
    await route.fulfill({ response, json: body });
  });

  await page.route('**/api/me', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body.user) {
      user = { ...body.user, avatarUpdatedAt };
      body.user = user;
    }
    await route.fulfill({ response, json: body });
  });

  await page.route('**/api/version', (route) =>
    route.fulfill({ json: { version: '0.7.0-beta.1', commit: 'test', node: '22.22.1' } }),
  );

  await page.route('**/api/me/avatar', async (route) => {
    const method = route.request().method();
    if (method === 'PUT') {
      uploads.push(route.request().postDataBuffer()?.toString('latin1') ?? '');
      avatarUpdatedAt = new Date().toISOString();
      await route.fulfill({ json: { user: { ...user!, avatarUpdatedAt } } });
      return;
    }
    if (method === 'DELETE') {
      avatarUpdatedAt = null;
      await route.fulfill({ json: { user: { ...user!, avatarUpdatedAt: null } } });
      return;
    }
    await route.fallback();
  });

  await page.route('**/api/users/*/avatar*', (route) =>
    route.fulfill({ body: PNG_8PX, contentType: 'image/png' }),
  );

  await login(page);
  await ensureWorkspaceShell(page);

  const dialog = await openProfile(page);
  const preview = dialog.locator('.settings-avatar-preview');
  const topbarAvatar = page.locator('.topbar .avatar');

  await expect(preview.locator('img')).toHaveCount(0);
  await expect(preview).not.toHaveText('');
  await expect(topbarAvatar.locator('img')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Загрузить' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Удалить' })).toHaveCount(0);
  await expect(dialog.locator('.settings-avatar .settings-hint')).toHaveText(
    'JPG, PNG или WebP до 2 МБ.',
  );

  const input = dialog.locator('.settings-avatar input[type="file"]');
  await expect(input).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp');

  await input.setInputFiles({ name: 'portrait.png', mimeType: 'image/png', buffer: PNG_8PX });

  await expect(preview.locator('img.avatar-image')).toHaveCount(1);
  await expect(preview.locator('img.avatar-image')).toHaveAttribute(
    'src',
    /^\/api\/users\/[0-9a-f-]+\/avatar\?v=\d+$/,
  );
  await expect(dialog.locator('.settings-notice')).toHaveText('Аватар обновлён');
  await expect(dialog.getByRole('button', { name: 'Заменить' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Удалить' })).toBeVisible();
  await expect(topbarAvatar.locator('img.avatar-image')).toHaveCount(1);

  expect(uploads).toHaveLength(1);
  expect(uploads[0]).toContain('image/jpeg');
  expect(uploads[0]).toContain('filename="avatar.jpg"');

  const box = await preview.boundingBox();
  expect(Math.round(box?.width ?? 0)).toBe(64);
  expect(Math.round(box?.height ?? 0)).toBe(64);
  const fit = await preview
    .locator('img.avatar-image')
    .evaluate((node) => getComputedStyle(node).objectFit);
  expect(fit).toBe('cover');
  const radius = await preview.evaluate((node) => getComputedStyle(node).borderRadius);
  expect(radius).toBe('50%');

  await dialog.getByRole('button', { name: 'Удалить' }).click();
  await expect(preview.locator('img')).toHaveCount(0);
  await expect(preview).not.toHaveText('');
  await expect(dialog.locator('.settings-notice')).toHaveText('Аватар удалён');
  await expect(dialog.getByRole('button', { name: 'Загрузить' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Удалить' })).toHaveCount(0);
  await expect(topbarAvatar.locator('img')).toHaveCount(0);
});

test('profile avatar keeps the previous image when upload fails', async ({ page }) => {
  const avatarUpdatedAt = new Date().toISOString();

  await page.route('**/api/auth/login', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body.user) body.user.avatarUpdatedAt = avatarUpdatedAt;
    await route.fulfill({ response, json: body });
  });

  await page.route('**/api/me', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body.user) body.user.avatarUpdatedAt = avatarUpdatedAt;
    await route.fulfill({ response, json: body });
  });

  await page.route('**/api/version', (route) =>
    route.fulfill({ json: { version: '0.7.0-beta.1', commit: 'test', node: '22.22.1' } }),
  );

  await page.route('**/api/me/avatar', async (route) => {
    if (route.request().method() !== 'PUT') {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 400,
      json: {
        error: 'Поддерживаются JPG, PNG и WebP',
        code: 'unsupported_avatar_type',
      },
    });
  });

  await page.route('**/api/users/*/avatar*', (route) =>
    route.fulfill({ body: PNG_8PX, contentType: 'image/png' }),
  );

  await login(page);
  await ensureWorkspaceShell(page);

  const dialog = await openProfile(page);
  const preview = dialog.locator('.settings-avatar-preview');
  await expect(preview.locator('img.avatar-image')).toHaveCount(1);
  await expect(dialog.getByRole('button', { name: 'Заменить' })).toBeVisible();
  const before = await preview.locator('img.avatar-image').getAttribute('src');

  await dialog
    .locator('.settings-avatar input[type="file"]')
    .setInputFiles({ name: 'portrait.png', mimeType: 'image/png', buffer: PNG_8PX });

  await expect(dialog.locator('.settings-error')).toHaveText('Поддерживаются JPG, PNG и WebP');
  await expect(dialog.locator('.settings-notice')).toHaveCount(0);
  await expect(preview.locator('img.avatar-image')).toHaveCount(1);
  await expect(preview.locator('img.avatar-image')).toHaveAttribute('src', before!);
  await expect(dialog.getByRole('button', { name: 'Заменить' })).toBeEnabled();
});
