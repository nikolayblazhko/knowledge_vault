import { useState, type FormEvent } from 'react';
import { describeError } from '../api';
import { IconSpinner, XIcon } from '../icons';

type Props = {
  initial: string;
  dir: string;
  isMarkdown: boolean;
  onClose: () => void;
  onRename: (name: string) => Promise<void>;
};

export function RenameDialog({ initial, dir, isMarkdown, onClose, onRename }: Props) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

          {error && <div className="form-error">{error}</div>}

          <button className="btn primary block" disabled={busy || !name.trim() || name.trim() === initial}>
            {busy && <IconSpinner className="spin" />}
            {busy ? 'Переименовываю…' : 'Переименовать'}
          </button>
        </form>
      </div>
    </div>
  );
}
