import { useCallback, useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { BackupInfo } from '../types';
import { IconSpinner } from '../icons';
import { ConfirmDialog } from './ConfirmDialog';
import { formatDateTime } from '../utils';

const RESTORE_CONFIRMATION = 'ВОССТАНОВИТЬ';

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
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BackupInfo | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<File | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await api.adminBackups();
      setBackups(result.backups);
      setMaintenance(result.maintenance.active);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const { backup } = await api.createAdminBackup();
      setNotice(`Резервная копия создана: ${backup.name}.`);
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
