import { z } from 'zod';
import { readSystemSetting, writeSystemSetting } from './systemSettings.js';

const SCHEDULE_KEY = 'backup.schedule';
const LAST_RUN_KEY = 'backup.lastRun';

export const RETENTION_MIN_DAYS = 1;
export const RETENTION_MAX_DAYS = 365;
export const DEFAULT_RETENTION_DAYS = 14;
export const DEFAULT_BACKUP_TIME = '03:30';
export const DEFAULT_BACKUP_TIMEZONE = 'Europe/Moscow';
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const TIMEZONE_MAX_LENGTH = 64;

/** Time zones offered by the admin UI; any IANA name is accepted by the API. */
export const BACKUP_TIMEZONES = [
  'UTC',
  'Europe/Kaliningrad',
  'Europe/Moscow',
  'Europe/Samara',
  'Asia/Yekaterinburg',
  'Asia/Omsk',
  'Asia/Novosibirsk',
  'Asia/Krasnoyarsk',
  'Asia/Irkutsk',
  'Asia/Yakutsk',
  'Asia/Vladivostok',
  'Asia/Magadan',
  'Asia/Kamchatka',
] as const;

export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export const backupScheduleSchema = z
  .object({
    enabled: z.boolean(),
    time: z.string().trim().regex(TIME_RE, 'Укажите время в формате ЧЧ:ММ'),
    timezone: z
      .string()
      .trim()
      .min(1, 'Укажите часовой пояс')
      .max(TIMEZONE_MAX_LENGTH)
      .refine(isValidTimeZone, 'Неизвестный часовой пояс'),
    retentionDays: z
      .number()
      .int()
      .min(RETENTION_MIN_DAYS)
      .max(RETENTION_MAX_DAYS, `Не больше ${RETENTION_MAX_DAYS} дней`),
  })
  .strict();

export type BackupSchedule = z.infer<typeof backupScheduleSchema>;

export const DEFAULT_BACKUP_SCHEDULE: BackupSchedule = {
  enabled: false,
  time: DEFAULT_BACKUP_TIME,
  timezone: DEFAULT_BACKUP_TIMEZONE,
  retentionDays: DEFAULT_RETENTION_DAYS,
};

export type BackupRunStatus = 'ok' | 'failed' | 'skipped';

export type BackupRun = {
  at: string;
  status: BackupRunStatus;
  name?: string;
  size?: number;
  error?: string;
};

export type BackupScheduleState = {
  schedule: BackupSchedule;
  lastRun: BackupRun | null;
};

function normalizeSchedule(value: unknown): BackupSchedule {
  const source = (value ?? {}) as Partial<BackupSchedule>;
  const parsed = backupScheduleSchema.safeParse({
    enabled: source.enabled ?? DEFAULT_BACKUP_SCHEDULE.enabled,
    time: source.time ?? DEFAULT_BACKUP_SCHEDULE.time,
    timezone: source.timezone ?? DEFAULT_BACKUP_SCHEDULE.timezone,
    retentionDays: source.retentionDays ?? DEFAULT_BACKUP_SCHEDULE.retentionDays,
  });
  return parsed.success ? parsed.data : DEFAULT_BACKUP_SCHEDULE;
}

function normalizeRun(value: unknown): BackupRun | null {
  if (!value || typeof value !== 'object') return null;
  const source = value as Partial<BackupRun>;
  if (typeof source.at !== 'string' || Number.isNaN(Date.parse(source.at))) return null;
  const status: BackupRunStatus =
    source.status === 'ok' || source.status === 'failed' ? source.status : 'skipped';
  const run: BackupRun = { at: source.at, status };
  if (typeof source.name === 'string') run.name = source.name;
  if (typeof source.size === 'number') run.size = source.size;
  if (typeof source.error === 'string') run.error = source.error.slice(0, 300);
  return run;
}

export async function loadBackupSchedule(): Promise<BackupScheduleState> {
  const [scheduleRow, runRow] = await Promise.all([
    readSystemSetting(SCHEDULE_KEY),
    readSystemSetting(LAST_RUN_KEY),
  ]);
  return {
    schedule: normalizeSchedule(scheduleRow?.value),
    lastRun: normalizeRun(runRow?.value),
  };
}

export async function saveBackupSchedule(
  schedule: BackupSchedule,
  updatedBy: string,
): Promise<BackupScheduleState> {
  await writeSystemSetting(SCHEDULE_KEY, schedule, updatedBy);
  return loadBackupSchedule();
}

export async function saveBackupRun(run: BackupRun): Promise<void> {
  await writeSystemSetting(LAST_RUN_KEY, run, null);
}

export type LocalParts = { date: string; time: string };

/** Wall-clock date and time of an instant in the given time zone. */
export function localParts(instant: Date, timeZone: string): LocalParts {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
  };
}

/**
 * A run is due when the wall clock in the schedule time zone matches the
 * configured time. Successful runs are deduplicated per local day so a restart
 * inside the same minute cannot create a second archive.
 */
export function isRunDue(
  now: Date,
  schedule: BackupSchedule,
  lastRun: BackupRun | null,
): boolean {
  if (!schedule.enabled) return false;
  const current = localParts(now, schedule.timezone);
  if (current.time !== schedule.time) return false;
  if (lastRun?.status !== 'ok') return true;
  return localParts(new Date(lastRun.at), schedule.timezone).date !== current.date;
}

/** Next wall-clock occurrence of the scheduled time, at most a week ahead. */
export function nextRunAt(schedule: BackupSchedule, now: Date): Date | null {
  if (!schedule.enabled) return null;
  const base = Math.floor(now.getTime() / 60_000) * 60_000;
  for (let step = 1; step <= 7 * 1440; step += 1) {
    const candidate = new Date(base + step * 60_000);
    if (localParts(candidate, schedule.timezone).time === schedule.time) return candidate;
  }
  return null;
}
