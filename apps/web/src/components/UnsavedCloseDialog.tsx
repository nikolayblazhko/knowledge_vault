import { IconSpinner, XIcon } from '../icons';

type Props = {
  path: string;
  busy: boolean;
  onCancel: () => void;
  onSave: () => void;
  onDiscard: () => void;
};

export function UnsavedCloseDialog({ path, busy, onCancel, onSave, onDiscard }: Props) {
  return (
    <div
      className="modal-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="modal narrow"
        role="dialog"
        aria-modal="true"
        aria-label="Несохранённые изменения"
      >
        <div className="modal-head">
          <div>
            <h2>Несохранённые изменения</h2>
            <p>{path}</p>
          </div>
          <button className="icon-btn" onClick={onCancel} disabled={busy} aria-label="Закрыть">
            <XIcon />
          </button>
        </div>

        <p className="unsaved-text">
          Если закрыть без сохранения, текст останется в черновике и его можно будет
          восстановить при следующем открытии заметки.
        </p>

        <div className="dialog-actions unsaved-actions">
          <button className="btn" onClick={onCancel} disabled={busy}>
            Отмена
          </button>
          <button className="btn danger-ghost" onClick={onDiscard} disabled={busy}>
            Закрыть без сохранения
          </button>
          <button className="btn primary" onClick={onSave} disabled={busy}>
            {busy && <IconSpinner className="spin" />}
            {busy ? 'Сохраняю…' : 'Сохранить и закрыть'}
          </button>
        </div>
      </div>
    </div>
  );
}
