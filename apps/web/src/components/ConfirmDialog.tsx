import { useState } from 'react';
import { describeError } from '../api';
import { IconSpinner, XIcon } from '../icons';
import { Modal } from './Modal';

type Props = {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  confirmationText?: string;
  confirmationLabel?: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
};

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  danger = false,
  confirmationText,
  confirmationLabel = 'Введите название для подтверждения',
  onClose,
  onConfirm,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const canConfirm = !confirmationText || typed.trim() === confirmationText;

  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal ariaLabel={title} onClose={onClose} className="narrow">
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            <p>{message}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <XIcon />
          </button>
        </div>

        {confirmationText && (
          <label className="field confirm-field">
            <span>{confirmationLabel}</span>
            <input
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              placeholder={confirmationText}
              autoFocus
            />
          </label>
        )}

        {error && <div className="form-error">{error}</div>}

        <div className="dialog-actions">
          <button className="btn" onClick={onClose} disabled={busy}>
            Отмена
          </button>
          <button
            className={danger ? 'btn danger' : 'btn primary'}
            onClick={confirm}
            disabled={busy || !canConfirm}
          >
            {busy && <IconSpinner className="spin" />}
            {busy ? 'Выполняю…' : confirmLabel}
          </button>
        </div>
    </Modal>
  );
}
