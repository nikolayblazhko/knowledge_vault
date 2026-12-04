import { useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { CopyFolderResult, CopyNoteResult, Vault, Workspace } from '../types';
import { IconSpinner, XIcon } from '../icons';

export type CopyKind = 'note' | 'folder';

type Props = {
  sourceVaultId: string;
  sourcePath: string;
  sourceTitle: string;
  kind: CopyKind;
  organizations: Workspace[];
  onClose: () => void;
  onCopied: (result: CopyNoteResult | CopyFolderResult) => void;
};

export function CopyNoteDialog({
  sourceVaultId,
  sourcePath,
  sourceTitle,
  kind,
  organizations,
  onClose,
  onCopied,
}: Props) {
  const [organizationId, setOrganizationId] = useState(organizations[0]?.id ?? '');
  const [vaults, setVaults] = useState<Vault[]>([]);
  const [vaultId, setVaultId] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  useEffect(() => {
    if (!organizationId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setVaultId('');
    (async () => {
      try {
        const response = await api.vaults(organizationId);
        if (cancelled) return;
        setVaults(response.vaults);
        setVaultId(response.vaults[0]?.id ?? '');
      } catch (err) {
        if (!cancelled) setError(describeError(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [organizationId]);

  async function copy() {
    if (!vaultId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result =
        kind === 'folder'
          ? await api.copyFolder(sourceVaultId, {
              path: sourcePath,
              targetVaultId: vaultId,
            })
          : await api.copyNote(sourceVaultId, {
              path: sourcePath,
              targetVaultId: vaultId,
            });
      onCopied(result);
      onClose();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal copy-note-dialog" role="dialog" aria-modal="true" aria-label="Скопировать заметку в организацию">
        <div className="modal-head">
          <div>
            <h2>
              {kind === 'folder'
                ? 'Скопировать папку в организацию'
                : 'Скопировать в организацию'}
            </h2>
            <p>{sourceTitle}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><XIcon /></button>
        </div>

        <div className="copy-note-body">
          <div className="note-preview">
            <span className="ico">◇</span>
            <div>
              <strong>{sourcePath}</strong>
              <small>
                {kind === 'folder'
                  ? 'Папка и все вложенные файлы будут скопированы'
                  : 'Исходная личная заметка останется на месте'}
              </small>
            </div>
          </div>

          {organizations.length === 0 ? (
            <div className="system-empty">
              <strong>Нет доступных организаций</strong>
              <p>Сначала создайте организацию или примите приглашение.</p>
            </div>
          ) : (
            <>
              <label className="field">
                <span>Организация</span>
                <select
                  value={organizationId}
                  onChange={(event) => setOrganizationId(event.target.value)}
                >
                  {organizations.map((organization) => (
                    <option key={organization.id} value={organization.id}>
                      {organization.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Репозиторий</span>
                <select
                  value={vaultId}
                  onChange={(event) => setVaultId(event.target.value)}
                  disabled={loading || vaults.length === 0}
                >
                  {loading ? (
                    <option value="">Загружаю…</option>
                  ) : vaults.length === 0 ? (
                    <option value="">В организации нет репозиториев</option>
                  ) : (
                    vaults.map((vault) => (
                      <option key={vault.id} value={vault.id}>{vault.name}</option>
                    ))
                  )}
                </select>
              </label>

              {!loading && vaults.length === 0 && (
                <p className="settings-hint">
                  Сначала создайте или подключите репозиторий в этой организации.
                </p>
              )}
            </>
          )}

          {error && <div className="form-error">{error}</div>}

          <p className="settings-hint">
            {kind === 'folder'
              ? 'Папка со всеми файлами будет скопирована. Существующие файлы в организации не перезаписываются.'
              : 'Заметка и локальные вложения будут скопированы. Ссылки на другие личные заметки могут не работать в организации.'}
          </p>
        </div>

        <div className="settings-actions">
          <button className="btn" onClick={onClose}>Отмена</button>
          <button
            className="btn primary"
            onClick={() => void copy()}
            disabled={!vaultId || loading || busy || organizations.length === 0}
          >
            {busy && <IconSpinner className="spin" />}
            {busy ? 'Копирую…' : 'Скопировать'}
          </button>
        </div>
      </div>
    </div>
  );
}
