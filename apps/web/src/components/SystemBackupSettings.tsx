import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, describeError } from '../api';
import type { BackupInfo, BackupRun, BackupSchedule } from '../types';
import { IconSpinner } from '../icons';
import { ConfirmDialog } from './ConfirmDialog';
import { formatDateTime } from '../utils';

const RESTORE_CONFIRMATION = 'ВОССТАНОВИТЬ';

/** Должен совпадать с BACKUP_TIMEZONES на API. */
const BACKUP_TIMEZONES = [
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
];

const SKIP_REASONS: Record<string, string> = {
  maintenance: 'шло восстановление или другая копия',
  disk_space: 'недостаточно свободного места на диске',
};

function runSummary(run: BackupRun): string {
  const when = formatDateTime(run.at);
  if (run.status === 'ok') {
    const size = run.size ? `, ${formatSize(run.size)}` : '';
    return `Последний запуск: ${when} — успешно${run.name ? ` (${run.name}${size})` : ''}.`;
  }
  if (run.status === 'failed') {
    return `Последний запуск: ${when} — ошибка${run.error ? `: ${run.error}` : ''}.`;
  }
  const reason = run.error ? SKIP_REASONS[run.error] ?? run.error : 'условия не выполнены';
  return `Последний запуск: ${when} — пропущено (${reason}).`;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} МБ`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1).replace('.', ',')} ГБ`;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function apiAlive(): Promise<boolean> {
  try {
    const response = await fetch('/api/health', { cache: 'no-store' });
    return response.ok;
  } catch {
    return false;
  }
}

async function waitForRestart(): Promise<boolean> {
  let sawDowntime = false;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    await sleep(700);
    if (await apiAlive()) {
      if (sawDowntime) {
        window.location.reload();
        return true;
      }
    } else {
      sawDowntime = true;
    }
  }
  return false;
}

type Props = {
  onChanged?: () => void;
};

export function SystemBackupSettings({ onChanged }: Props) {
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [maintenance, setMaintenance] = useState(false);
  const [schedule, setSchedule] = useState<BackupSchedule | null>(null);
  const [lastRun, setLastRun] = useState<BackupRun | null>(null);
  const [nextRunAt, setNextRunAt] = useState<string | null>(null);
  const [draft, setDraft] = useState<BackupSchedule | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BackupInfo | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<File | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const scheduleDirty = useMemo(
    () => Boolean(schedule && draft && JSON.stringify(schedule) !== JSON.stringify(draft)),
    [schedule, draft],
  );

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await api.adminBackups();
      setBackups(result.backups);
      setMaintenance(result.maintenance.active);
      setSchedule(result.schedule);
      setDraft(result.schedule);
      setLastRun(result.lastRun);
      setNextRunAt(result.nextRunAt);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveSchedule() {
    if (!draft) return;
    setSavingSchedule(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api.saveAdminBackupSchedule(draft);
      setSchedule(result.schedule);
      setDraft(result.schedule);
      setLastRun(result.lastRun);
      setNextRunAt(result.nextRunAt);
      setNotice('Расписание резервного копирования сохранено.');
      onChanged?.();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSavingSchedule(false);
    }
  }

  async function create() {
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const { backup, removed } = await api.createAdminBackup();
      const prunedNames = removed ?? [];
      const pruned =
        prunedNames.length > 0 ? ` Удалено устаревших копий: ${prunedNames.length}.` : '';
      setNotice(`Резервная копия создана: ${backup.name}.${pruned}`);
      await load();
      onChanged?.();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setCreating(false);
    }
  }

  async function remove(backup: BackupInfo) {
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      await api.deleteAdminBackup(backup.name);
      setNotice('Резервная копия удалена.');
      await load();
      onChanged?.();
    } finally {
      setDeleting(false);
    }
  }

  async function restore(file: File) {
    setError(null);
    setNotice(null);
    const result = await api.restoreAdminBackup(file, RESTORE_CONFIRMATION);
    setRestoreTarget(null);
    onChanged?.();
    setNotice(
      `Система восстановлена из архива от ${formatDateTime(result.manifest.createdAt)}. ` +
        `Предыдущее состояние сохранено как ${result.safetyBackup.name}. API перезапускается…`,
    );
    const restarted = await waitForRestart();
    if (!restarted) {
      throw new Error(
        'Система восстановлена, но API не отвечает. Обновите страницу через минуту.',
      );
    }
  }

  if (loading) {
    return <div className="settings-loading"><IconSpinner className="spin" /> Загружаю…</div>;
  }

  return (
    <section className="system-settings">
      <h3>Резервные копии</h3>
      <p className="settings-hint">
        Полная копия базы данных и файлов всех репозиториев. Архивы хранятся на сервере
        в каталоге данных API.
      </p>

      {error && <div className="form-error settings-error system-settings-message">{error}</div>}
      {notice && <div className="settings-notice system-settings-message">{notice}</div>}
      {maintenance && (
        <div className="settings-notice system-settings-message">
          Идёт резервное копирование или восстановление. Дождитесь завершения.
        </div>
      )}

      {schedule && draft && (
        <div className="backup-schedule">
          <h3>Расписание</h3>
          <p className="settings-hint">
            Копия создаётся раз в сутки в указанное время. После успешного создания новой
            копии архивы старше заданного срока удаляются автоматически.
          </p>

          <label className="check">
            <input
              type="checkbox"
              checked={draft.enabled}
              aria-label="Создавать копии по расписанию"
              onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
            />
            <span>Создавать резервные копии по расписанию</span>
          </label>

          <div className="system-form-row backup-schedule-row">
            <label className="field">
              <span>Время</span>
              <input
                type="time"
                value={draft.time}
                aria-label="Время копирования"
                disabled={!draft.enabled}
                onChange={(event) => setDraft({ ...draft, time: event.target.value })}
              />
            </label>
            <label className="field">
              <span>Часовой пояс</span>
              <select
                value={draft.timezone}
                aria-label="Часовой пояс"
                disabled={!draft.enabled}
                onChange={(event) => setDraft({ ...draft, timezone: event.target.value })}
              >
                {BACKUP_TIMEZONES.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Хранить, дней</span>
              <input
                type="number"
                min={1}
                max={365}
                value={draft.retentionDays}
                aria-label="Хранить копии, дней"
                onChange={(event) =>
                  setDraft({ ...draft, retentionDays: Number(event.target.value) })
                }
              />
            </label>
          </div>

          <div className="system-form-actions">
            <button
              className="btn primary"
              onClick={() => void saveSchedule()}
              disabled={savingSchedule || !scheduleDirty}
            >
              {savingSchedule && <IconSpinner className="spin" />}
              {savingSchedule ? 'Сохраняю…' : 'Сохранить расписание'}
            </button>
          </div>

          <p className="settings-hint backup-schedule-status">
            {draft.enabled
              ? nextRunAt
                ? `Следующая копия: ${formatDateTime(nextRunAt)}.`
                : 'Следующий запуск будет рассчитан после сохранения расписания.'
              : 'Автоматические копии выключены.'}
            {lastRun ? ` ${runSummary(lastRun)}` : ''}
          </p>
        </div>
      )}

      <div className="system-form-actions backup-actions">
        <button className="btn primary" onClick={() => void create()} disabled={creating || maintenance}>
          {creating && <IconSpinner className="spin" />}
          {creating ? 'Создаю…' : 'Создать копию'}
        </button>
      </div>

      <div className="system-list backup-list">
        {backups.length === 0 ? (
          <div className="system-empty">
            <strong>Резервных копий пока нет</strong>
            <p>Создайте первую копию перед крупными изменениями.</p>
          </div>
        ) : (
          backups.map((backup) => (
            <div className="system-row" key={backup.name}>
              <span className="org-list-icon">▣</span>
              <span className="system-row-main">
                <strong>{formatDateTime(backup.createdAt)}</strong>
                <small>
                  {formatSize(backup.size)} · {backup.name}
                </small>
              </span>
              <a
                className="btn"
                href={`/api/admin/backup/${encodeURIComponent(backup.name)}/download`}
                download={backup.name}
              >
                Скачать
              </a>
              <button
                className="btn danger"
                onClick={() => setDeleteTarget(backup)}
                disabled={deleting || maintenance}
              >
                Удалить
              </button>
            </div>
          ))
        )}
      </div>

      <div className="backup-restore">
        <h3>Восстановление</h3>
        <p className="settings-hint">
          Загрузите архив, созданный этим разделом. Текущая база данных и файлы будут
          заменены, поэтому перед восстановлением автоматически создаётся резервная копия.
          После завершения API перезапустится на несколько секунд.
        </p>

        <div className="system-form-actions">
          <label className="btn">
            Выбрать архив
            <input
              type="file"
              className="hidden-input"
              accept=".tar.gz,application/gzip"
              aria-label="Архив резервной копии"
              onChange={(event) => {
                setRestoreTarget(event.target.files?.[0] ?? null);
                setNotice(null);
              }}
            />
          </label>
          <span className="backup-file-name">
            {restoreTarget
              ? `${restoreTarget.name} · ${formatSize(restoreTarget.size)}`
              : 'Файл не выбран'}
          </span>
          <button
            className="btn danger"
            disabled={!restoreTarget || maintenance}
            onClick={() => setRestoreOpen(true)}
          >
            Восстановить
          </button>
        </div>
      </div>

      {deleteTarget && (
        <ConfirmDialog
          title="Удалить резервную копию?"
          message={`Архив ${deleteTarget.name} будет удалён с сервера без возможности восстановления.`}
          confirmLabel="Удалить копию"
          danger
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => remove(deleteTarget)}
        />
      )}

      {restoreOpen && restoreTarget && (
        <ConfirmDialog
          title="Восстановить систему?"
          message="Текущие данные будут заменены содержимым архива. Перед заменой будет создана резервная копия, а API перезапустится."
          confirmLabel="Восстановить систему"
          danger
          confirmationText={RESTORE_CONFIRMATION}
          confirmationLabel="Введите ВОССТАНОВИТЬ для подтверждения"
          onClose={() => setRestoreOpen(false)}
          onConfirm={() => restore(restoreTarget)}
        />
      )}
    </section>
  );
}
