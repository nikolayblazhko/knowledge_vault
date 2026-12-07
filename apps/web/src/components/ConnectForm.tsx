import { useState, type FormEvent } from 'react';
import { api, describeError } from '../api';
import { IconSpinner } from '../icons';
import type { SshKeyInfo, Vault } from '../types';
import { SshKeyPanel } from './SshKeyPanel';
import { TERMS } from '../i18n';

type Props = {
  onConnected: (vault: Vault) => void;
  autoFocus?: boolean;
  initialMode?: 'connect' | 'create';
  workspaceId?: string;
};

export function ConnectForm({
  onConnected,
  autoFocus = true,
  initialMode = 'connect',
  workspaceId,
}: Props) {
  const [mode, setMode] = useState<'connect' | 'create'>(initialMode);
  const [repoUrl, setRepoUrl] = useState('');
  const [token, setToken] = useState('');
  const [withToken, setWithToken] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ vault: Vault; ssh: SshKeyInfo } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (mode === 'connect' && !repoUrl.trim()) {
      setError(`Вставьте ссылку на ${TERMS.repositoryLower}`);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const result =
        mode === 'connect'
          ? await api.createVault({
              repoUrl: repoUrl.trim(),
              token: withToken && token.trim() ? token.trim() : undefined,
              name: name.trim() || undefined,
              workspaceId,
            })
          : await api.createVault({
              create: true,
              name: name.trim() || undefined,
              workspaceId,
            });
      if (result.needsKey && result.ssh) {
        setPending({ vault: result.vault, ssh: result.ssh });
      } else {
        onConnected(result.vault);
      }
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  if (pending) {
    return (
      <div className="connect">
        <SshKeyPanel
          vault={pending.vault}
          ssh={pending.ssh}
          onConnected={onConnected}
          onCancel={() => setPending(null)}
        />
      </div>
    );
  }

  const looksLikeSsh = /^(ssh:\/\/|[\w.-]+@)/i.test(repoUrl.trim());

  return (
    <div className="connect">
      <div className="segmented full" role="tablist" aria-label="Способ подключения">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'connect'}
          className={mode === 'connect' ? 'active' : ''}
          onClick={() => setMode('connect')}
        >
          Подключить {TERMS.repositoryLower}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'create'}
          className={mode === 'create' ? 'active' : ''}
          onClick={() => setMode('create')}
        >
          Создать новый
        </button>
      </div>

      <form className="connect-form" onSubmit={submit}>
        {mode === 'connect' ? (
          <>
            <label className="field">
              <span>URL {TERMS.repositoryGenitive}</span>
              <input
                value={repoUrl}
                onChange={(event) => setRepoUrl(event.target.value)}
                placeholder="https://github.com/you/notes, git@github.com:you/notes.git или you/notes"
                spellCheck={false}
                autoFocus={autoFocus}
                required
              />
            </label>

            <label className="field">
              <span>
                Название <em>необязательно</em>
              </span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={`По умолчанию — имя ${TERMS.repositoryGenitive}`}
                maxLength={120}
              />
            </label>

            {looksLikeSsh ? (
              <p className="field-hint ssh-hint">
                Для SSH токен не нужен: на следующем шаге сгенерируем deploy-ключ и покажем, куда
                его добавить.
              </p>
            ) : (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={withToken}
                  onChange={(event) => setWithToken(event.target.checked)}
                />
                Приватный {TERMS.repositoryLower}
              </label>
            )}

            {withToken && !looksLikeSsh && (
              <label className="field">
                <span>Токен доступа</span>
                <input
                  type="password"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  placeholder="ghp_… или токен Gitea/GitLab"
                  autoComplete="off"
                />
              </label>
            )}
          </>
        ) : (
          <>
            <label className="field">
              <span>Название</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Моя база знаний"
                maxLength={120}
                autoFocus={autoFocus}
              />
            </label>
            <p className="field-hint">
              Создадим локальный git-репозиторий на сервере и добавим приветственную заметку.
              Позже его можно будет запушить на GitHub или в Gitea.
            </p>
          </>
        )}

        {error && <div className="form-error">{error}</div>}

        <button className="btn primary block" disabled={busy}>
          {busy && <IconSpinner className="spin" />}
          {busy
            ? mode === 'connect'
              ? `Клонирую ${TERMS.repositoryLower}…`
              : `Создаю ${TERMS.repositoryLower}…`
            : mode === 'connect'
              ? 'Подключить'
              : 'Создать и открыть'}
        </button>

        <p className="form-hint">
          HTTPS — публично или по токену. SSH — по deploy-ключу, который выдадим на следующем
          шаге. Токены и ключи хранятся в зашифрованном виде и не попадают в URL.
        </p>
      </form>
    </div>
  );
}
