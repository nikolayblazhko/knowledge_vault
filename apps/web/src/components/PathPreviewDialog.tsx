import { useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { PathPreview } from '../types';
import { IconSpinner, XIcon } from '../icons';

type Props = {
  vaultId: string;
  from: string;
  to: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  onDontAsk?: () => void;
};

export function PathPreviewDialog({ vaultId, from, to, onClose, onConfirm, onDontAsk }: Props) {
  const [preview, setPreview] = useState<PathPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dontAsk, setDontAsk] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .previewMovePath(vaultId, from, to)
      .then((response) => {
        if (!cancelled) setPreview(response);
      })
      .catch((err) => {
        if (!cancelled) setError(describeError(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [vaultId, from, to]);

  async function confirm() {
    if (busy || loading || error) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      if (dontAsk) onDontAsk?.();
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
      <div
        className="modal narrow path-preview"
        role="dialog"
        aria-modal="true"
        aria-label="Предпросмотр перемещения"
      >
        <div className="modal-head">
          <div>
            <h2>{preview?.type === 'dir' ? 'Переместить папку?' : 'Переместить заметку?'}</h2>
            <p className="settings-mono">{from} → {to}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <XIcon />
          </button>
        </div>

        {loading ? (
          <div className="settings-loading">
            <IconSpinner className="spin" /> Проверяю ссылки…
          </div>
        ) : (
          <PathPreviewSummary preview={preview} />
        )}

        {error && <div className="form-error">{error}</div>}

        {onDontAsk && (
          <label className="check path-preview-check">
            <input
              type="checkbox"
              checked={dontAsk}
              onChange={(event) => setDontAsk(event.target.checked)}
            />
            <span>Не спрашивать больше</span>
          </label>
        )}

        <div className="dialog-actions">
          <button className="btn" onClick={onClose} disabled={busy}>
            Отмена
          </button>
          <button
            className="btn primary"
            onClick={() => void confirm()}
            disabled={busy || loading || Boolean(error)}
          >
            {busy && <IconSpinner className="spin" />}
            {busy ? 'Перемещаю…' : 'Переместить'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PathPreviewSummary({ preview }: { preview: PathPreview | null }) {
  if (!preview) return null;
  const files = preview.files.slice(0, 12);
  return (
    <div className="path-preview-summary">
      <p>
        Будет перемещено <strong>{preview.moved}</strong>{' '}
        {preview.moved === 1 ? 'файл' : 'файлов'}.
        {preview.linksUpdated > 0 ? (
          <>
            {' '}Ссылки обновятся в <strong>{preview.files.length}</strong>{' '}
            {preview.files.length === 1 ? 'файле' : 'файлах'} — около{' '}
            <strong>{preview.linksUpdated}</strong> ссылок.
          </>
        ) : (
          ' Ссылки в других заметках не изменятся.'
        )}
      </p>
      {files.length > 0 && (
        <ul className="path-preview-list">
          {files.map((file) => (
            <li key={file.path}>
              <span className="settings-mono">{file.path}</span>
              <span>{file.links} ссыл.</span>
            </li>
          ))}
        </ul>
      )}
      {preview.files.length > files.length && (
        <p className="settings-hint">И ещё {preview.files.length - files.length} файлов…</p>
      )}
    </div>
  );
}
