import { useState, type FormEvent } from 'react';
import { api, describeError } from '../api';
import type { Vault, Workspace } from '../types';
import { IconSpinner, XIcon } from '../icons';
import { ConnectForm } from './ConnectForm';
import { Modal } from './Modal';
import { TERMS } from '../i18n';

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
      <Modal ariaLabel={`${TERMS.repository} ${TERMS.organizationGenitive}`} onClose={finish} className="workspace-create">
          <div className="modal-head">
            <div>
              <h2>{TERMS.repository} {TERMS.organizationGenitive}</h2>
              <p>{workspace.name} · выберите, где будет храниться база знаний</p>
            </div>
            <button className="icon-btn" onClick={() => finish()} aria-label="Закрыть">
              <XIcon />
            </button>
          </div>
          <p className="settings-hint" style={{ marginTop: 0 }}>
            Можно создать локальный git-репозиторий на сервере или подключить существующий
            удалённый. Настроить позже тоже можно — {TERMS.organizationLower} уже создана.
          </p>
          <ConnectForm
            workspaceId={workspace.id}
            initialMode="create"
            onConnected={(vault) => finish(vault)}
          />
          <button className="btn block workspace-skip" onClick={() => finish()}>
            Пропустить и настроить позже
          </button>
      </Modal>
    );
  }

  return (
    <Modal ariaLabel={`Новая ${TERMS.organizationLower}`} onClose={onClose} className="narrow">
        <div className="modal-head">
          <div>
            <h2>Новая {TERMS.organizationLower}</h2>
            <p>Общее {TERMS.spaceLower} для команды. Личные заметки останутся отдельно.</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <XIcon />
          </button>
        </div>
        <form className="connect-form" onSubmit={submit}>
          <label className="field">
            <span>Название {TERMS.organizationGenitive}</span>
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
            удалённый {TERMS.repositoryLower}.
          </p>
          {error && <div className="form-error">{error}</div>}
          <button className="btn primary block" disabled={busy || !name.trim()}>
            {busy && <IconSpinner className="spin" />}
            {busy ? 'Создаю…' : 'Продолжить'}
          </button>
        </form>
    </Modal>
  );
}
