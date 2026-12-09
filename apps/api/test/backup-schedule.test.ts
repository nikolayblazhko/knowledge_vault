import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs/promises';
import path from 'node:path';
import { query } from '../src/db.js';
import { env } from '../src/env.js';
import { deleteSystemSetting } from '../src/systemSettings.js';
import { pruneBackups } from '../src/backup.js';
import {
  DEFAULT_BACKUP_SCHEDULE,
  isRunDue,
  loadBackupSchedule,
  localParts,
  nextRunAt,
  saveBackupSchedule,
  type BackupSchedule,
} from '../src/backupSchedule.js';
import { runScheduledBackup } from '../src/backupRunner.js';
import { beginMaintenance, endMaintenance } from '../src/maintenance.js';
import { registerUser, startApp, type TestUser } from './helpers.js';

let app: FastifyInstance;
let admin: TestUser;
let member: TestUser;

const schedule: BackupSchedule = {
  enabled: true,
  time: '04:15',
  timezone: 'Asia/Yekaterinburg',
  retentionDays: 30,
};

beforeAll(async () => {
  app = await startApp();
  admin = await registerUser(app);
  await query('update users set is_system_admin = true where id = $1', [admin.userId]);
  member = await registerUser(app);
});

afterAll(async () => {
  await saveBackupSchedule(DEFAULT_BACKUP_SCHEDULE, admin.userId).catch(() => undefined);
  await deleteSystemSetting('backup.lastRun').catch(() => undefined);
  await app.close();
});

describe('backup schedule settings', () => {
  it('требует права администратора', async () => {
    const read = await member.request('GET', '/admin/backup');
    expect(read.statusCode).toBe(403);
    const write = await member.request('PATCH', '/admin/backup/schedule', schedule);
    expect(write.statusCode).toBe(403);
  });

  it('возвращает значения по умолчанию', async () => {
    await deleteSystemSetting('backup.schedule');
    const response = await admin.request('GET', '/admin/backup');
    expect(response.statusCode).toBe(200);
    const body = admin.json(response);
    expect(body.schedule).toEqual(DEFAULT_BACKUP_SCHEDULE);
    expect(body.lastRun).toBeNull();
    expect(body.nextRunAt).toBeNull();
  });

  it('отклоняет некорректное расписание', async () => {
    const cases = [
      { ...schedule, time: '25:00' },
      { ...schedule, time: '4:15' },
      { ...schedule, timezone: 'Mars/Olympus' },
      { ...schedule, timezone: '' },
      { ...schedule, retentionDays: 0 },
      { ...schedule, retentionDays: 400 },
      { ...schedule, retentionDays: 2.5 },
    ];
    for (const value of cases) {
      const response = await admin.request('PATCH', '/admin/backup/schedule', value);
      expect(response.statusCode, JSON.stringify(value)).toBe(400);
      expect(admin.json(response).code).toBe('validation_error');
    }
  });

  it('сохраняет расписание, считает следующий запуск и пишет аудит', async () => {
    const response = await admin.request('PATCH', '/admin/backup/schedule', schedule);
    expect(response.statusCode).toBe(200);
    const body = admin.json(response);
    expect(body.schedule).toEqual(schedule);
    expect(body.nextRunAt).toBeTruthy();
    expect(new Date(body.nextRunAt).getTime()).toBeGreaterThan(Date.now());

    const reloaded = await admin.request('GET', '/admin/backup');
    expect(admin.json(reloaded).schedule).toEqual(schedule);

    const audit = await query<{ action: string }>(
      'select action from audit_log where actor_id = $1 and action = $2',
      [admin.userId, 'system.backup.schedule'],
    );
    expect(audit.rowCount).toBe(1);
  });
});

describe('schedule timing', () => {
  const now = new Date('2026-03-10T01:15:30.000Z');

  it('срабатывает только в настроенную минуту локального времени', () => {
    const due: BackupSchedule = {
      enabled: true,
      time: '06:15',
      timezone: 'Asia/Yekaterinburg',
      retentionDays: 14,
    };
    expect(localParts(now, 'Asia/Yekaterinburg')).toEqual({
      date: '2026-03-10',
      time: '06:15',
    });
    expect(isRunDue(now, due, null)).toBe(true);
    expect(isRunDue(now, { ...due, time: '06:16' }, null)).toBe(false);
    expect(isRunDue(now, { ...due, enabled: false }, null)).toBe(false);
  });

  it('не повторяет успешный запуск в тот же день, но повторяет на следующий', () => {
    const due: BackupSchedule = {
      enabled: true,
      time: '06:15',
      timezone: 'Asia/Yekaterinburg',
      retentionDays: 14,
    };
    const ranToday = { at: '2026-03-10T01:15:10.000Z', status: 'ok' as const };
    expect(isRunDue(now, due, ranToday)).toBe(false);
    const ranYesterday = { at: '2026-03-09T01:15:10.000Z', status: 'ok' as const };
    expect(isRunDue(now, due, ranYesterday)).toBe(true);
    const failedToday = { at: '2026-03-10T01:15:10.000Z', status: 'failed' as const };
    expect(isRunDue(now, due, failedToday)).toBe(true);
  });

  it('вычисляет следующий запуск в пределах недели', () => {
    const due: BackupSchedule = {
      enabled: true,
      time: '06:15',
      timezone: 'Asia/Yekaterinburg',
      retentionDays: 14,
    };
    const next = nextRunAt(due, now);
    expect(next).not.toBeNull();
    expect(localParts(next as Date, due.timezone)).toEqual({
      date: '2026-03-11',
      time: '06:15',
    });
    expect(nextRunAt({ ...due, enabled: false }, now)).toBeNull();
  });
});

describe('retention', () => {
  it('удаляет старые архивы вместе с контрольными суммами, оставляя свежие', async () => {
    const directory = path.join(env.dataDir, 'backups');
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const oldName = 'vault-20200101-000000-001.tar.gz';
    const freshName = 'vault-20990101-000000-002.tar.gz';
    for (const name of [oldName, freshName]) {
      await fs.writeFile(path.join(directory, name), 'archive');
      await fs.writeFile(path.join(directory, `${name}.sha256`), 'deadbeef');
    }
    const oldDate = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    await fs.utimes(path.join(directory, oldName), oldDate, oldDate);
    await fs.utimes(path.join(directory, `${oldName}.sha256`), oldDate, oldDate);

    const removed = await pruneBackups(14);
    expect(removed).toContain(oldName);
    await expect(fs.stat(path.join(directory, oldName))).rejects.toThrow();
    await expect(fs.stat(path.join(directory, `${oldName}.sha256`))).rejects.toThrow();
    expect((await fs.stat(path.join(directory, freshName))).isFile()).toBe(true);

    await fs.unlink(path.join(directory, freshName)).catch(() => undefined);
    await fs.unlink(path.join(directory, `${freshName}.sha256`)).catch(() => undefined);
  });

  it('не удаляет ничего при отключённом хранении', async () => {
    expect(await pruneBackups(0)).toEqual([]);
  });
});

describe('scheduled run guards', () => {
  it('ничего не делает, если расписание выключено', async () => {
    await saveBackupSchedule({ ...DEFAULT_BACKUP_SCHEDULE, enabled: false }, admin.userId);
    await deleteSystemSetting('backup.lastRun');
    expect(await runScheduledBackup(new Date())).toBeNull();
  });

  it('пропускает запуск во время восстановления и фиксирует пропуск', async () => {
    await deleteSystemSetting('backup.lastRun');
    const now = new Date();
    const parts = localParts(now, 'UTC');
    await saveBackupSchedule(
      { enabled: true, time: parts.time, timezone: 'UTC', retentionDays: 14 },
      admin.userId,
    );

    beginMaintenance('restore');
    try {
      const run = await runScheduledBackup(now);
      expect(run).toMatchObject({ status: 'skipped', error: 'maintenance' });
    } finally {
      endMaintenance();
    }

    const state = await loadBackupSchedule();
    expect(state.lastRun).toMatchObject({ status: 'skipped', error: 'maintenance' });
  });
});
