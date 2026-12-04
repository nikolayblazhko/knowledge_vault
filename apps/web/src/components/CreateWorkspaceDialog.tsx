import { useState, type FormEvent } from 'react';
import { api, describeError } from '../api';
import type { Vault, Workspace } from '../types';
import { IconSpinner, XIcon } from '../icons';
import { ConnectForm } from './ConnectForm';

type Props = {
  onClose: () => void;
  onCreated: (workspace: Workspace, workspaces: Workspace[], vault?: Vault) => void;
};

export function CreateWorkspaceDialog({ onClose, onCreated }: Props) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);

  function finish(vault?: Vault) {
    if (!workspace) {
      onClose();
      return;
    }
    onCreated(workspace, workspaces, vault);
    onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const clean = name.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.createWorkspace(clean);
      setWorkspace(result.workspace);
      setWorkspaces(result.workspaces);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  if (workspace) {
    return (
      <div
        className="modal-scrim"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) finish();
        }}
      >
        <div className="modal workspace-create" role="dialog" aria-modal="true" aria-label="Репозиторий организации">
          <div className="modal-head">
            <div>
              <h2>Репозиторий организации</h2>
              <p>{workspace.name} · выберите, где будет храниться база знаний</p>
            </div>
            <button className="icon-btn" onClick={() => finish()} aria-label="Закрыть">
              <XIcon />
            </button>
          </div>
          <p className="settings-hint" style={{ marginTop: 0 }}>
            Можно создать локальный git-репозиторий на сервере или подключить существующий
            удалённый. Настроить позже тоже можно — организация уже создана.
          </p>
          <ConnectForm
            workspaceId={workspace.id}
            initialMode="create"
            onConnected={(vault) => finish(vault)}
          />
          <button className="btn block workspace-skip" onClick={() => finish()}>
            Пропустить и настроить позже
          </button>
        </div>
      </div>
    );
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
            Вы станете владельцем и администратором. На следующем шаге выберете локальный или
            удалённый репозиторий.
          </p>
          {error && <div className="form-error">{error}</div>}
          <button className="btn primary block" disabled={busy || !name.trim()}>
            {busy && <IconSpinner className="spin" />}
            {busy ? 'Создаю…' : 'Продолжить'}
          </button>
        </form>
      </div>
    </div>
  );
}
