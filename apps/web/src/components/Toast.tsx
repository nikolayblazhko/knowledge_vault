import { XIcon } from '../icons';

type Props = {
  message: string;
  onClose: () => void;
};

export function Toast({ message, onClose }: Props) {
  const error = /ошиб|не удалось|нельзя|не найден|конфликт|не сохран|недостаточно/i.test(message);
  return (
    <div className={error ? 'toast error' : 'toast success'} role={error ? 'alert' : 'status'}>
      <span className="toast-icon" aria-hidden="true">{error ? '!' : '✓'}</span>
      <span className="toast-message">{message}</span>
      <button className="toast-close" onClick={onClose} aria-label="Закрыть уведомление">
        <XIcon />
      </button>
    </div>
  );
}
