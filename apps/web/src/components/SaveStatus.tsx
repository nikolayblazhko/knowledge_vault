type Props = {
  savedAt: string | null;
  saving: boolean;
  dirty: boolean;
  error: string | null;
  onRetry?: () => void;
};

function ago(iso: string): string {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 5) return 'только что';
  if (seconds < 60) return `${seconds} с назад`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.round(minutes / 60);
  return `${hours} ч назад`;
}

export function SaveStatus({ savedAt, saving, dirty, error, onRetry }: Props) {
  if (error) {
    return (
      <button className="save-state error" onClick={onRetry} title={error}>
        <span className="save-dot" /> Не сохранено · повторить
      </button>
    );
  }
  if (saving) {
    return (
      <span className="save-state warn"><span className="save-dot" /> Сохраняется…</span>
    );
  }
  if (dirty) {
    return (
      <span className="save-state warn"><span className="save-dot" /> Не сохранено</span>
    );
  }
  return (
    <span className="save-state">
      <span className="save-dot" />
      {savedAt ? `Сохранено · ${ago(savedAt)}` : 'Сохранено'}
    </span>
  );
}
