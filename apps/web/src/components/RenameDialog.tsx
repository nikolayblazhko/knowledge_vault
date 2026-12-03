import { useEffect, useRef, useState, type FormEvent } from 'react';
import { describeError } from '../api';
import { IconSpinner, XIcon } from '../icons';
import type { PathPreview } from '../types';
import { PathPreviewSummary } from './PathPreviewDialog';

type Props = {
  initial: string;
  dir: string;
  isMarkdown: boolean;
  onClose: () => void;
  onRename: (name: string) => Promise<void>;
  onPreview?: (name: string) => Promise<PathPreview | null>;
};

export function RenameDialog({
  initial,
  dir,
  isMarkdown,
  onClose,
  onRename,
  onPreview,
}: Props) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PathPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewSeqRef = useRef(0);
  const onPreviewRef = useRef(onPreview);
  onPreviewRef.current = onPreview;

  useEffect(() => {
    if (!onPreviewRef.current) return;
    const clean = name.trim();
    if (!clean || clean === initial) {
      setPreview(null);
      setPreviewLoading(false);
      return;
    }

    const seq = ++previewSeqRef.current;
    setPreviewLoading(true);
    const timer = window.setTimeout(() => {
      void onPreviewRef
        .current?.(clean)
        .then((result) => {
          if (seq === previewSeqRef.current) setPreview(result);
        })
        .catch(() => {
          if (seq === previewSeqRef.current) setPreview(null);
        })
        .finally(() => {
          if (seq === previewSeqRef.current) setPreviewLoading(false);
        });
    }, 450);

    return () => {
      window.clearTimeout(timer);
    };
  }, [name, initial]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const clean = name.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onRename(clean);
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
      <div className="modal narrow" role="dialog" aria-modal="true" aria-label="Переименовать">
        <div className="modal-head">
          <div>
            <h2>Переименовать</h2>
            <p>
              {dir ? `Путь: ${dir}/` : 'Корень репозитория'}
              {isMarkdown ? ' · расширение .md добавится само' : ''}
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <XIcon />
          </button>
        </div>

        <form className="connect-form" onSubmit={submit}>
          <label className="field">
            <span>Новое имя</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={120}
              autoFocus
              required
            />
          </label>

          {previewLoading ? (
            <div className="settings-loading path-preview-loading">
              <IconSpinner className="spin" /> Проверяю ссылки…
            </div>
          ) : (
            <PathPreviewSummary preview={preview} />
          )}

          {error && <div className="form-error">{error}</div>}

          <button
            className="btn primary block"
            disabled={busy || previewLoading || !name.trim() || name.trim() === initial}
          >
            {busy && <IconSpinner className="spin" />}
            {busy ? 'Переименовываю…' : 'Переименовать'}
          </button>
        </form>
      </div>
    </div>
  );
}
