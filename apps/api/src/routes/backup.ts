import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { logAudit, requireSystemAdmin, requireUser } from '../auth.js';
import {
  backupPath,
  createBackup,
  deleteBackup,
  listBackups,
  pruneBackups,
  restoreBackup,
} from '../backup.js';
import {
  backupScheduleSchema,
  loadBackupSchedule,
  nextRunAt,
  saveBackupSchedule,
} from '../backupSchedule.js';
import { env } from '../env.js';
import { HttpError, parseInput } from '../http.js';
import {
  beginMaintenance,
  endMaintenance,
  isMaintenanceActive,
  isMaintenanceFatal,
  maintenanceSnapshot,
} from '../maintenance.js';

const RESTORE_CONFIRMATION = 'ВОССТАНОВИТЬ';

function maxUploadBytes(): number {
  const megabytes = Number.isFinite(env.backupMaxUploadMb) ? env.backupMaxUploadMb : 4096;
  return Math.max(1, Math.floor(megabytes)) * 1024 * 1024;
}

function scheduleRestart(): void {
  setTimeout(() => process.exit(0), 1500);
}

function tooLarge(): HttpError {
  return new HttpError(
    413,
    `Архив больше ${Math.floor(maxUploadBytes() / (1024 * 1024))} МБ`,
    'backup_too_large',
  );
}

function isTooLargeError(error: unknown): boolean {
  const value = error as { statusCode?: number; code?: string };
  return value.statusCode === 413 || value.code === 'FST_REQ_FILE_TOO_LARGE';
}

export default async function backupRoutes(app: FastifyInstance): Promise<void> {
  app.get('/admin/backup', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    const { schedule, lastRun } = await loadBackupSchedule();
    const next = nextRunAt(schedule, new Date());
    return {
      backups: await listBackups(),
      maintenance: maintenanceSnapshot(),
      schedule,
      lastRun,
      nextRunAt: next ? next.toISOString() : null,
    };
  });

  app.patch('/admin/backup/schedule', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    const schedule = parseInput(backupScheduleSchema, request.body);
    const state = await saveBackupSchedule(schedule, user.id);
    await logAudit(request, user.id, 'system.backup.schedule', 'system_settings', {
      ...schedule,
    });
    const next = nextRunAt(state.schedule, new Date());
    return { ...state, nextRunAt: next ? next.toISOString() : null };
  });

  app.post('/admin/backup', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);

    beginMaintenance('backup');
    try {
      const backup = await createBackup('manual');
      const { schedule } = await loadBackupSchedule();
      const removed = await pruneBackups(schedule.retentionDays).catch(() => [] as string[]);
      await logAudit(request, user.id, 'system.backup.create', 'system_settings', {
        name: backup.name,
        size: backup.size,
        removed: removed.length,
      });
      return { backup, removed };
    } catch (error) {
      request.log.error({ err: error }, 'backup creation failed');
      throw new HttpError(
        500,
        'Не удалось создать резервную копию. Проверьте журнал API.',
        'backup_failed',
      );
    } finally {
      endMaintenance();
    }
  });

  app.get('/admin/backup/:filename/download', async (request, reply) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    const { filename } = request.params as { filename: string };
    const archive = backupPath(filename);

    let stat;
    try {
      stat = await fs.stat(archive);
      if (!stat.isFile()) throw new Error('not a file');
    } catch {
      throw new HttpError(404, 'Резервная копия не найдена', 'backup_not_found');
    }

    reply
      .header('Content-Type', 'application/gzip')
      .header('Content-Length', String(stat.size))
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('Cache-Control', 'no-store');
    return reply.send(createReadStream(archive));
  });

  app.delete('/admin/backup/:filename', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);
    const { filename } = request.params as { filename: string };
    await deleteBackup(filename);
    await logAudit(request, user.id, 'system.backup.delete', 'system_settings', {
      name: filename,
    });
    return { ok: true };
  });

  app.post('/admin/backup/restore', async (request) => {
    const user = await requireUser(request);
    await requireSystemAdmin(user.id);

    if (isMaintenanceActive()) {
      throw new HttpError(
        409,
        'Уже выполняется резервное копирование или восстановление',
        'maintenance_active',
      );
    }

    const uploadDir = path.join(env.dataDir, 'tmp');
    await fs.mkdir(uploadDir, { recursive: true, mode: 0o700 });
    let uploadPath = '';
    let confirmation = '';
    let originalName = '';

    try {
      const parts = request.parts({
        limits: {
          fileSize: maxUploadBytes(),
          files: 1,
          fields: 10,
          fieldSize: 4096,
        },
      });

      for await (const part of parts) {
        if (part.type === 'file') {
          if (part.fieldname !== 'archive' || uploadPath) {
            part.file.resume();
            continue;
          }
          if (part.filename && !part.filename.toLowerCase().endsWith('.tar.gz')) {
            part.file.resume();
            throw new HttpError(
              400,
              'Загрузите архив с расширением .tar.gz',
              'backup_invalid',
            );
          }
          originalName = part.filename || 'archive.tar.gz';
          uploadPath = path.join(
            uploadDir,
            `restore-upload-${crypto.randomBytes(8).toString('hex')}.tar.gz`,
          );
          await pipeline(part.file, createWriteStream(uploadPath, { mode: 0o600 }));
          if (part.file.truncated) throw tooLarge();
          continue;
        }

        if (part.fieldname === 'confirmation') {
          confirmation = String(part.value);
        }
      }

      if (!uploadPath) {
        throw new HttpError(400, 'Архив не приложен', 'backup_required');
      }
      if (confirmation.trim() !== RESTORE_CONFIRMATION) {
        throw new HttpError(
          400,
          `Введите ${RESTORE_CONFIRMATION} для подтверждения восстановления`,
          'restore_confirmation_required',
        );
      }

      request.log.warn(
        { user: user.email, archive: originalName },
        'system restore started',
      );

      const result = await restoreBackup(uploadPath);
      scheduleRestart();
      return {
        ok: true,
        restarting: true,
        manifest: result.manifest,
        safetyBackup: result.safetyBackup,
      };
    } catch (error) {
      if (isMaintenanceFatal()) {
        scheduleRestart();
      }
      if (isTooLargeError(error)) throw tooLarge();
      if (error instanceof HttpError) throw error;
      request.log.error({ err: error }, 'system restore failed');
      throw new HttpError(
        500,
        isMaintenanceFatal()
          ? 'Не удалось восстановить систему. API будет перезапущен; проверьте журнал.'
          : 'Не удалось восстановить систему. Проверьте журнал API.',
        'backup_restore_failed',
      );
    } finally {
      if (uploadPath) await fs.unlink(uploadPath).catch(() => undefined);
    }
  });
}
