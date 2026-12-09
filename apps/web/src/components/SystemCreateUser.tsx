import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, describeError } from '../api';
import { PlusIcon } from '../icons';

type Props = {
  onCreated: () => void;
};

type Credentials = { email: string; password: string };

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function generatePassword(length = 16): string {
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => PASSWORD_ALPHABET[value % PASSWORD_ALPHABET.length]).join('');
}

export function SystemCreateUser({ onCreated }: Props) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSystemAdmin, setIsSystemAdmin] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Credentials | null>(null);
  const [copied, setCopied] = useState(false);

  function reset() {
    setOpen(false);
    setName('');
    setEmail('');
    setPassword('');
    setIsSystemAdmin(false);
    setReveal(false);
    setError(null);
    setCopied(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!name.trim()) {
      setError('Укажите имя');
      return;
    }
    if (!email.trim()) {
      setError('Укажите email');
      return;
    }
    if (!password) {
      setError('Укажите пароль или сгенерируйте его');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const result = await api.adminCreateUser({
        name: name.trim(),
        email: email.trim(),
        password,
        isSystemAdmin,
      });
      setCreated({ email: result.user.email, password });
      reset();
      onCreated();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSaving(false);
    }
  }

  async function copyCredentials() {
    if (!created) return;
    const text = `Email: ${created.email}\nПароль: ${created.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="system-create">
      <div className="system-create-head">
        <div className="system-create-title">
          <strong>Создание пользователя</strong>
          <small>Аккаунт сразу получает личное пространство. Пароль задаётся вручную или генерируется.</small>
        </div>
        {!open && (
          <button className="btn primary" onClick={() => setOpen(true)}>
            <PlusIcon /> Создать пользователя
          </button>
        )}
      </div>

      {open && (
        <form className="system-settings-form system-create-form" onSubmit={(event) => void submit(event)}>
          <label className="field">
            <span>Имя</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Иван Петров"
              autoComplete="off"
            />
          </label>

          <label className="field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="ivan@example.com"
              autoComplete="off"
            />
          </label>

          <div className="field">
            <span>Пароль</span>
            <div className="system-create-password">
              <input
                type={reveal ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Не короче минимальной длины"
                autoComplete="new-password"
              />
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setPassword(generatePassword());
                  setReveal(true);
                }}
              >
                Сгенерировать
              </button>
              <button type="button" className="btn" onClick={() => setReveal((value) => !value)}>
                {reveal ? 'Скрыть' : 'Показать'}
              </button>
            </div>
          </div>

          <label className="check">
            <input
              type="checkbox"
              checked={isSystemAdmin}
              onChange={(event) => setIsSystemAdmin(event.target.checked)}
            />
            <span>Администратор Vault — полный доступ к администрированию системы</span>
          </label>

          <div className="system-form-actions">
            <button className="btn primary" type="submit" disabled={saving}>
              {saving ? 'Создаю…' : 'Создать пользователя'}
            </button>
            <button className="btn" type="button" onClick={reset} disabled={saving}>
              Отмена
            </button>
          </div>
        </form>
      )}

      {error && <div className="form-error settings-error system-settings-message">{error}</div>}

      {created && (
        <div className="system-create-result" role="status">
          <strong>Пользователь создан</strong>
          <p>Передайте данные входа. Пароль показывается один раз — сохраните его сейчас.</p>
          <div className="system-create-credentials">
            <code>{created.email}</code>
            <code>{created.password}</code>
          </div>
          <div className="system-form-actions">
            <button type="button" className="btn" onClick={() => void copyCredentials()}>
              {copied ? 'Скопировано' : 'Скопировать'}
            </button>
            <button type="button" className="btn" onClick={() => setCreated(null)}>
              Скрыть
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
