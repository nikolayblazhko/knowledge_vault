import { recordAudit } from './audit.js';
import { createBackup, freeDiskBytes, pruneBackups } from './backup.js';
import {
  isRunDue,
  loadBackupSchedule,
  saveBackupRun,
  type BackupRun,
} from './backupSchedule.js';
import { beginMaintenance, endMaintenance, isMaintenanceActive } from './maintenance.js';

const MIN_FREE_BYTES = 512 * 1024 * 1024;
const TICK_MS = 30_000;

let ticking = false;
let timer: NodeJS.Timeout | null = null;

function runRecord(status: BackupRun['status'], extra: Partial<BackupRun> = {}): BackupRun {
  return { at: new Date().toISOString(), status, ...extra };
}

async function skip(reason: 'maintenance' | 'disk_space'): Promise<BackupRun> {
  const run = runRecord('skipped', { error: reason });
  console.warn(`[backup] scheduled backup skipped: ${reason}`);
  await saveBackupRun(run).catch((error) => {
    console.error('[backup] failed to save scheduled run', error);
  });
  if (reason === 'disk_space') {
    await recordAudit({
      actorId: null,
      action: 'system.backup.schedule_failed',
      entity: 'system_settings',
      meta: { error: reason },
      ua: 'scheduler',
    });
  }
  return run;
}

/**
 * Runs one scheduled backup if the wall clock matches the configured time and
 * no successful run happened today yet. Returns the recorded run, or null when
 * nothing was due.
 */
export async function runScheduledBackup(now = new Date()): Promise<BackupRun | null> {
  if (ticking) return null;
  ticking = true;
  try {
    const { schedule, lastRun } = await loadBackupSchedule();
    if (!isRunDue(now, schedule, lastRun)) return null;
    if (isMaintenanceActive()) return skip('maintenance');

    const free = await freeDiskBytes();
    if (free !== null && free < MIN_FREE_BYTES) return skip('disk_space');

    try {
      beginMaintenance('backup');
    } catch {
      return skip('maintenance');
    }

    try {
      const backup = await createBackup('scheduled');
      const removed = await pruneBackups(schedule.retentionDays).catch(() => [] as string[]);
      const run = runRecord('ok', { name: backup.name, size: backup.size });
      await saveBackupRun(run);
      await recordAudit({
        actorId: null,
        action: 'system.backup.scheduled',
        entity: 'system_settings',
        meta: {
          name: backup.name,
          size: backup.size,
          retentionDays: schedule.retentionDays,
          removed: removed.length,
        },
        ua: 'scheduler',
      });
      return run;
    } finally {
      endMaintenance();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'backup failed';
    const run = runRecord('failed', { error: message.slice(0, 300) });
    console.error('[backup] scheduled backup failed', error);
    await saveBackupRun(run).catch(() => undefined);
    await recordAudit({
      actorId: null,
      action: 'system.backup.schedule_failed',
      entity: 'system_settings',
      meta: { error: message.slice(0, 300) },
      ua: 'scheduler',
    });
    return run;
  } finally {
    ticking = false;
  }
}

export function startBackupScheduler(): void {
  if (timer) return;
  timer = setInterval(() => void runScheduledBackup(), TICK_MS);
  timer.unref?.();
  void runScheduledBackup();
}

export function stopBackupScheduler(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
