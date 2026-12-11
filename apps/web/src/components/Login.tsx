import { useState, type FormEvent } from 'react';
import { api, describeError } from '../api';
import { IconSpinner } from '../icons';
import type { Session } from '../types';
import { TERMS } from '../i18n';

export function Login({
  onAuth,
  passwordMinLength = 8,
  domainHint = null,
}: {
  onAuth: (session: Session) => void;
  passwordMinLength?: number;
  domainHint?: string | null;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const session =
        mode === 'login'
          ? await api.login(email.trim(), password)
          : await api.register(name.trim(), email.trim(), password);
      onAuth(session);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-screen login-page">
      <div className="auth-glow" aria-hidden="true" />
      <div className="auth-brand">
        <span className="brand-mark">V</span>
        <span>Vault</span>
      </div>

      <div className="login-layout">
      <form className="auth-card login-card" onSubmit={submit}>
        <h1>{mode === 'login' ? 'Вход' : 'Создать аккаунт'}</h1>
        <p className="auth-sub">База знаний на git — на вашем сервере</p>

        <div className="segmented full" role="tablist" aria-label="Вход или регистрация">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={mode === 'login' ? 'active' : ''}
            onClick={() => setMode('login')}
          >
            Вход
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={mode === 'register' ? 'active' : ''}
            onClick={() => setMode('register')}
          >
            Регистрация
          </button>
        </div>

        {mode === 'register' && (
          <label className="field">
            <span>Имя</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={80}
              autoComplete="name"
              placeholder="Как к вам обращаться"
            />
          </label>
        )}

        <label className="field">
          <span>Email</span>
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            autoComplete="email"
            placeholder="you@example.com"
            autoFocus
          />
        </label>

        {mode === 'register' && domainHint && (
          <p className="auth-note auth-domain-hint">
            Регистрация доступна с почтой: {domainHint}
          </p>
        )}

        <label className="field">
          <span>Пароль</span>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            minLength={mode === 'register' ? passwordMinLength : 1}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            placeholder={
              mode === 'register'
                ? `Минимум ${passwordMinLength} ${passwordMinLength === 1 ? 'символ' : passwordMinLength < 5 ? 'символа' : 'символов'}`
                : '••••••••'
            }
          />
        </label>

        {error && <div className="form-error">{error}</div>}

        <button className="btn primary block" disabled={busy}>
          {busy && <IconSpinner className="spin" />}
          {mode === 'login' ? 'Войти' : 'Создать аккаунт'}
        </button>

        <p className="auth-note">
          Первый аккаунт становится владельцем {TERMS.spaceGenitive}. Заметки хранятся в вашем git.
        </p>
      </form>

      <aside className="login-aside">
        <h2>Заметки в Markdown, история в git</h2>
        <div className="login-benefit">
          <span className="login-benefit-icon" aria-hidden="true">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M5 2.5h7l3 3v12H5z" strokeLinejoin="round" />
              <path d="M12 2.5v3h3M7.5 9.5h5M7.5 12.5h5" strokeLinecap="round" />
            </svg>
          </span>
          <div>
            <b>Файлы остаются вашими</b>
            <p>Заметки лежат в вашем git-репозитории как обычный Markdown.</p>
          </div>
        </div>
        <div className="login-benefit">
          <span className="login-benefit-icon" aria-hidden="true">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
              <circle cx="5" cy="4.5" r="2" />
              <circle cx="15" cy="4.5" r="2" />
              <circle cx="10" cy="15.5" r="2" />
              <path d="M5 6.5v2a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-2M10 10.5v3" strokeLinecap="round" />
            </svg>
          </span>
          <div>
            <b>Каждое сохранение — коммит</b>
            <p>История, откат и совместная работа без отдельного экспорта.</p>
          </div>
        </div>
      </aside>
      </div>
    </div>
  );
}
