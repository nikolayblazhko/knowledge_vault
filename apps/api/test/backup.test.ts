import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs/promises';
import path from 'node:path';
import { query } from '../src/db.js';
import { env } from '../src/env.js';
import { parseTarEntry } from '../src/backup.js';
import { registerUser, startApp, type TestUser } from './helpers.js';

let app: FastifyInstance;
let admin: TestUser;
let member: TestUser;

const archiveName = 'vault-20250101-120000-000.tar.gz';
const archiveBody = Buffer.from('not-a-real-backup');

beforeAll(async () => {
  app = await startApp();
  admin = await registerUser(app);
  await query('update users set is_system_admin = true where id = $1', [admin.userId]);
  member = await registerUser(app);

  const directory = path.join(env.dataDir, 'backups');
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.writeFile(path.join(directory, archiveName), archiveBody);
  await fs.writeFile(path.join(directory, `${archiveName}.sha256`), 'deadbeef');
  await fs.writeFile(path.join(directory, 'notes.txt'), 'ignored');
});

afterAll(async () => {
  await app.close();
});

describe('backup administration', () => {
  it('показывает только корректные архивы и требует права администратора', async () => {
    const forbidden = await member.request('GET', '/admin/backup');
    expect(forbidden.statusCode).toBe(403);

    const response = await admin.request('GET', '/admin/backup');
    expect(response.statusCode).toBe(200);
    const body = admin.json(response);
    expect(body.maintenance.active).toBe(false);
    const backup = body.backups.find((item: { name: string }) => item.name === archiveName);
    expect(backup).toMatchObject({ name: archiveName, size: archiveBody.byteLength });
    expect(body.backups.some((item: { name: string }) => item.name === 'notes.txt')).toBe(false);
  });

  it('скачивает архив и отклоняет некорректные имена', async () => {
    const download = await admin.request(
      'GET',
      `/admin/backup/${encodeURIComponent(archiveName)}/download`,
    );
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toBe('application/gzip');
    expect(download.headers['content-disposition']).toContain(archiveName);
    expect(download.rawPayload.equals(archiveBody)).toBe(true);

    const invalid = await admin.request('GET', '/admin/backup/notes.txt/download');
    expect(invalid.statusCode).toBe(400);
    expect(admin.json(invalid).code).toBe('backup_name_invalid');
  });

  it('удаляет архив вместе с контрольной суммой', async () => {
    const missing = await admin.request(
      'DELETE',
      '/admin/backup/vault-20990101-000000-000.tar.gz',
    );
    expect(missing.statusCode).toBe(404);
    expect(admin.json(missing).code).toBe('backup_not_found');

    const removed = await admin.request('DELETE', `/admin/backup/${archiveName}`);
    expect(removed.statusCode).toBe(200);
    expect(admin.json(removed)).toEqual({ ok: true });

    const files = await fs.readdir(path.join(env.dataDir, 'backups'));
    expect(files).not.toContain(archiveName);
    expect(files).not.toContain(`${archiveName}.sha256`);
  });

  it('не принимает восстановление без файла и подтверждения', async () => {
    const boundary = '----vault-backup-test';
    const withoutFile = await admin.request(
      'POST',
      '/admin/backup/restore',
      Buffer.from(`--${boundary}--\r\n`),
      { 'content-type': `multipart/form-data; boundary=${boundary}` },
    );
    expect(withoutFile.statusCode).toBe(400);
    expect(admin.json(withoutFile).code).toBe('backup_required');
    const body = Buffer.from(
      [
        `--${boundary}`,
        'Content-Disposition: form-data; name="archive"; filename="backup.tar.gz"',
        'Content-Type: application/gzip',
        '',
        'fake archive',
        `--${boundary}`,
        'Content-Disposition: form-data; name="confirmation"',
        '',
        'НЕТ',
        `--${boundary}--`,
        '',
      ].join('\r\n'),
    );
    const wrongConfirmation = await admin.request(
      'POST',
      '/admin/backup/restore',
      body,
      { 'content-type': `multipart/form-data; boundary=${boundary}` },
    );
    expect(wrongConfirmation.statusCode).toBe(400);
    expect(admin.json(wrongConfirmation).code).toBe('restore_confirmation_required');
  });

  it('разбирает tar-листинг с секундами и без них', () => {
    expect(parseTarEntry('-rw-r--r-- 0/0 123 2026-12-08 09:20 manifest.json')).toEqual({
      type: '-',
      name: 'manifest.json',
    });
    expect(parseTarEntry('-rw-r--r-- 0/0 123 2026-12-08 09:20:53 db.sql')).toEqual({
      type: '-',
      name: 'db.sql',
    });
    expect(parseTarEntry('drwxr-xr-x 0/0 0 2026-12-08 09:20:53 repos/')).toEqual({
      type: 'd',
      name: 'repos/',
    });
    expect(parseTarEntry('lrwxrwxrwx 0/0 0 2026-12-08 09:20:53 link')).toEqual({
      type: 'l',
      name: 'link',
    });
    expect(parseTarEntry('not a tar listing')).toBeNull();
  });
});
