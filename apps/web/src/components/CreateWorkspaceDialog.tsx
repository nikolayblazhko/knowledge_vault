import { useState, type FormEvent } from 'react';
import { api, describeError } from '../api';
import type { Workspace } from '../types';
import { IconSpinner, XIcon } from '../icons';

type Props = {
  onClose: () => void;
  onCreated: (workspace: Workspace, workspaces: Workspace[]) => void;
};

export function CreateWorkspaceDialog({ onClose, onCreated }: Props) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const clean = name.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.createWorkspace(clean);
      await api
        .createVault({ workspaceId: result.workspace.id, name: 'База знаний', create: true })
        .catch(() => undefined);
      onCreated(result.workspace, result.workspaces);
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
      <div className="modal narrow" role="dialog" aria-modal="true" aria-label="Новая организация">
        <div className="modal-head">
          <div>
            <h2>Новая организация</h2>
            <p>Общее пространство для команды. Личные заметки останутся отдельно.</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <XIcon />
          </button>
        </div>
        <form className="connect-form" onSubmit={submit}>
          <label className="field">
            <span>Название организации</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Например, Acme"
              maxLength={120}
              autoFocus
              required
            />
          </label>
          <p className="settings-hint">
            Вы станете владельцем. Пригласить участников можно будет сразу после создания.
          </p>
          {error && <div className="form-error">{error}</div>}
          <button className="btn primary block" disabled={busy || !name.trim()}>
            {busy && <IconSpinner className="spin" />}
            {busy ? 'Создаю…' : 'Создать организацию'}
          </button>
        </form>
      </div>
    </div>
  );
}
