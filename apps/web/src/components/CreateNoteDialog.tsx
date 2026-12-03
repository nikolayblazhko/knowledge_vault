import { useState, type FormEvent } from 'react';
import { describeError } from '../api';
import { IconSpinner, XIcon } from '../icons';

type Props = {
  onClose: () => void;
  onCreate: (title: string) => Promise<void>;
  kind?: 'note' | 'folder';
  dir?: string;
  initialTitle?: string;
};

export function CreateNoteDialog({
  onClose,
  onCreate,
  kind = 'note',
  dir,
  initialTitle = '',
}: Props) {
  const [title, setTitle] = useState(initialTitle);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const clean = title.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onCreate(clean);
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
        className="modal narrow"
        role="dialog"
        aria-modal="true"
        aria-label={kind === 'folder' ? 'Новая папка' : 'Новая заметка'}
      >
        <div className="modal-head">
          <div>
            <h2>{kind === 'folder' ? 'Новая папка' : 'Новая заметка'}</h2>
            <p>
              {kind === 'folder'
                ? dir
                  ? `Папка появится внутри «${dir}»`
                  : 'Папка появится в корне репозитория'
                : dir
                  ? `Файл появится внутри «${dir}»`
                  : 'Файл появится в корне репозитория'}{' '}
              и сразу уйдёт в коммит
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <XIcon />
          </button>
        </div>

        <form className="connect-form" onSubmit={submit}>
          <label className="field">
            <span>Название</span>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={kind === 'folder' ? 'Например, Проекты' : 'Например, Заметки со встречи'}
              maxLength={120}
              autoFocus
              required
            />
          </label>

          {error && <div className="form-error">{error}</div>}

          <button className="btn primary block" disabled={busy || !title.trim()}>
            {busy && <IconSpinner className="spin" />}
            {busy ? 'Создаю…' : kind === 'folder' ? 'Создать папку' : 'Создать заметку'}
          </button>
        </form>
      </div>
    </div>
  );
}
