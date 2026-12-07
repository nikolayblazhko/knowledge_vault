import { useState } from 'react';
import { api, describeError } from '../api';
import { IconSpinner } from '../icons';
import type { SshKeyInfo, Vault } from '../types';
import { TERMS } from '../i18n';

type Props = {
  vault: Vault;
  ssh: SshKeyInfo;
  onConnected: (vault: Vault) => void;
  onCancel: () => void;
};

export function SshKeyPanel({ vault, ssh, onConnected, onCancel }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(ssh.publicKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Не удалось скопировать автоматически — выделите ключ и скопируйте вручную.');
    }
  }

  async function checkAccess() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.connectVault(vault.id);
      onConnected(result.vault);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    await api.deleteVault(vault.id).catch(() => undefined);
    onCancel();
  }

  return (
    <div className="ssh-panel">
      <div className="ssh-head">
        <span className="ssh-badge">SSH</span>
        <div>
          <h3>Добавьте ключ в {TERMS.repositoryLower}</h3>
          <p>
            {ssh.user}@{ssh.host ?? 'host'}
            {ssh.port !== 22 ? `:${ssh.port}` : ''} · {vault.name}
          </p>
        </div>
      </div>

      <ol className="ssh-steps">
        <li>Скопируйте публичный ключ ниже.</li>
        <li>{ssh.instructions}</li>
        <li>Вернитесь сюда и нажмите «Проверить доступ».</li>
      </ol>

      <div className="ssh-key-box">
        <pre className="ssh-key">{ssh.publicKey}</pre>
        <button type="button" className="btn" onClick={() => void copyKey()}>
          {copied ? 'Скопировано' : 'Копировать'}
        </button>
      </div>

      <div className="ssh-meta">
        Отпечаток: <code>{ssh.fingerprint || 'не определён'}</code>
      </div>

      {ssh.keysUrl && (
        <a className="ssh-link" href={ssh.keysUrl} target="_blank" rel="noopener noreferrer">
          Открыть настройки SSH на {ssh.host ?? 'хосте'} ↗
        </a>
      )}

      {error && <div className="form-error">{error}</div>}

      <div className="ssh-actions">
        <button type="button" className="btn" onClick={() => void cancel()} disabled={busy}>
          Отмена
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={() => void checkAccess()}
          disabled={busy}
        >
          {busy && <IconSpinner className="spin" />}
          {busy ? 'Проверяю…' : 'Проверить доступ'}
        </button>
      </div>

      <p className="form-hint">
        Ключ создан только для этого {TERMS.repositoryGenitive}. Приватная часть хранится в
        зашифрованном виде на
        сервере и никогда не отдаётся в интерфейс.
      </p>
    </div>
  );
}
