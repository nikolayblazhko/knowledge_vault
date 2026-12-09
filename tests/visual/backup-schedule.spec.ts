import { expect, test } from '@playwright/test';
import { CREDENTIALS_MISSING, email, login, password } from './helpers';

test.skip(!email || !password, CREDENTIALS_MISSING);

test('backup schedule is editable and persisted', async ({ page }) => {
  await login(page);
  const me = await page.request.get('/api/me');
  const session = (await me.json()) as { user?: { isSystemAdmin?: boolean } };
  test.skip(!session.user?.isSystemAdmin, 'Set VAULT_TEST_EMAIL to a system administrator account');

  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Администрирование системы' })).toBeVisible();
  await page.getByRole('button', { name: 'Резервные копии' }).click();

  await expect(page.getByRole('heading', { name: 'Расписание' })).toBeVisible();
  const enabled = page.getByLabel('Создавать копии по расписанию');
  const time = page.getByLabel('Время копирования');
  const timezone = page.getByLabel('Часовой пояс');
  const retention = page.getByLabel('Хранить копии, дней');
  const save = page.getByRole('button', { name: 'Сохранить расписание' });
  const status = page.locator('.backup-schedule-status');

  // Приводим расписание к выключенному состоянию, чтобы тест не зависел от прошлых прогонов.
  // Поля времени и пояса активны только при включённом расписании, поэтому включаем его первым.
  await enabled.check();
  await time.fill('03:30');
  await timezone.selectOption('Europe/Moscow');
  await retention.fill('14');
  await enabled.uncheck();
  if (await save.isEnabled()) await save.click();
  await expect(status).toContainText('Автоматические копии выключены.');
  await expect(time).toBeDisabled();
  await expect(timezone).toBeDisabled();

  await enabled.check();
  await time.fill('05:45');
  await timezone.selectOption('Asia/Novosibirsk');
  await retention.fill('7');
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.locator('.settings-notice')).toHaveText(
    'Расписание резервного копирования сохранено.',
  );
  await expect(status).toContainText('Следующая копия:');

  // Поля расписания стоят в один ряд и не выходят за пределы панели.
  const panel = await page.locator('.system-settings').boundingBox();
  const row = await page.locator('.backup-schedule-row').boundingBox();
  expect(panel).not.toBeNull();
  expect(row).not.toBeNull();
  expect(row!.width).toBeLessThanOrEqual(panel!.width + 1);
  const bottoms = await page
    .locator('.backup-schedule-row .field')
    .evaluateAll((fields) => fields.map((field) => Math.round(field.getBoundingClientRect().bottom)));
  expect(bottoms).toHaveLength(3);
  expect(new Set(bottoms).size).toBe(1);

  const stored = await page.request.get('/api/admin/backup');
  expect(stored.ok()).toBe(true);
  const body = (await stored.json()) as {
    schedule: { enabled: boolean; time: string; timezone: string; retentionDays: number };
    nextRunAt: string | null;
  };
  expect(body.schedule).toEqual({
    enabled: true,
    time: '05:45',
    timezone: 'Asia/Novosibirsk',
    retentionDays: 7,
  });
  expect(body.nextRunAt).toBeTruthy();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Администрирование системы' })).toBeVisible();
  await page.getByRole('button', { name: 'Резервные копии' }).click();
  await expect(page.getByLabel('Создавать копии по расписанию')).toBeChecked();
  await expect(page.getByLabel('Время копирования')).toHaveValue('05:45');
  await expect(page.getByLabel('Часовой пояс')).toHaveValue('Asia/Novosibirsk');
  await expect(page.getByLabel('Хранить копии, дней')).toHaveValue('7');

  // Возвращаем значения по умолчанию.
  await page.getByLabel('Время копирования').fill('03:30');
  await page.getByLabel('Часовой пояс').selectOption('Europe/Moscow');
  await page.getByLabel('Хранить копии, дней').fill('14');
  await page.getByLabel('Создавать копии по расписанию').uncheck();
  await page.getByRole('button', { name: 'Сохранить расписание' }).click();
  await expect(page.locator('.backup-schedule-status')).toContainText(
    'Автоматические копии выключены.',
  );

  const reset = await page.request.get('/api/admin/backup');
  const resetBody = (await reset.json()) as { schedule: { enabled: boolean } };
  expect(resetBody.schedule.enabled).toBe(false);
});
