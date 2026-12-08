import { useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { MailSettings, MailSettingsInput } from '../types';
import { IconSpinner } from '../icons';

const EMPTY: MailSettingsInput = {
  host: '',
  port: 587,
  secure: false,
  username: '',
  fromName: 'Vault',
  fromAddress: '',
};

type Props = {
  onChanged?: () => void;
};

export function SystemMailSettings({ onChanged }: Props) {
  const [draft, setDraft] = useState<MailSettingsInput>(EMPTY);
  const [hasPassword, setHasPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .adminMail()
      .then(({ settings }) => {
        if (cancelled) return;
        setDraft(toInput(settings));
        setHasPassword(settings.hasPassword);
      })
      .catch((err) => {
        if (!cancelled) setError(describeError(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function patch<K extends keyof MailSettingsInput>(key: K, value: MailSettingsInput[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setNotice(null);
  }

  async function save() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const { settings } = await api.saveAdminMail({
        ...draft,
        ...(password ? { password } : {}),
      });
      setDraft(toInput(settings));
      setHasPassword(settings.hasPassword);
      setPassword('');
      setNotice('Настройки почты сохранены.');
      onChanged?.();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSaving(false);
    }
  }

  async function test() {
    setTesting(true);
    setError(null);
    setNotice(null);
    try {
      const { to } = await api.testAdminMail();
      setNotice(`Тестовое письмо отправлено на ${to}.`);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setTesting(false);
    }
  }

  if (loading) {
    return <div className="settings-loading"><IconSpinner className="spin" /> Загружаю…</div>;
  }

  return (
    <section className="system-settings">
      <h3>Почта</h3>
      <p className="settings-hint">
        SMTP-сервер для отправки уведомлений. Пароль хранится в зашифрованном виде и не
        отображается после сохранения.
      </p>

      {error && <div className="form-error settings-error system-settings-message">{error}</div>}
      {notice && <div className="settings-notice system-settings-message">{notice}</div>}

      <div className="system-settings-form">
        <div className="system-form-row">
          <label className="field">
            <span>SMTP-сервер</span>
            <input
              value={draft.host}
              onChange={(event) => patch('host', event.target.value)}
              placeholder="smtp.example.com"
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span>Порт</span>
            <input
              type="number"
              min={1}
              max={65535}
              value={draft.port}
              onChange={(event) => patch('port', Number(event.target.value))}
            />
          </label>
        </div>

        <label className="check">
          <input
            type="checkbox"
            checked={draft.secure}
            onChange={(event) => patch('secure', event.target.checked)}
          />
          <span>Неявное шифрование TLS (обычно порт 465)</span>
        </label>

        <label className="field">
          <span>Имя пользователя</span>
          <input
            value={draft.username}
            onChange={(event) => patch('username', event.target.value)}
            placeholder="Оставьте пустым, если SMTP без авторизации"
            autoComplete="off"
          />
        </label>

        <label className="field">
          <span>Пароль</span>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={hasPassword ? 'Сохранён — введите новый, чтобы заменить' : 'Не задан'}
            autoComplete="new-password"
          />
        </label>

        <div className="system-form-row">
          <label className="field">
            <span>Имя отправителя</span>
            <input
              value={draft.fromName}
              onChange={(event) => patch('fromName', event.target.value)}
              placeholder="Vault"
            />
          </label>
          <label className="field">
            <span>Адрес отправителя</span>
            <input
              value={draft.fromAddress}
              onChange={(event) => patch('fromAddress', event.target.value)}
              placeholder="vault@example.com"
              autoComplete="off"
            />
          </label>
        </div>

        <div className="system-form-actions">
          <button className="btn primary" onClick={() => void save()} disabled={saving || testing}>
            {saving ? 'Сохраняю…' : 'Сохранить'}
          </button>
          <button className="btn" onClick={() => void test()} disabled={saving || testing}>
            {testing ? 'Отправляю…' : 'Отправить тестовое письмо'}
          </button>
          <span className="settings-hint">Письмо придёт на вашу почту.</span>
        </div>
      </div>
    </section>
  );
}

function toInput(settings: MailSettings): MailSettingsInput {
  return {
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    username: settings.username,
    fromName: settings.fromName,
    fromAddress: settings.fromAddress,
  };
}
