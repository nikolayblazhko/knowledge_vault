import { useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { InstanceSettings, OrganizationCreation } from '../types';
import { IconSpinner, PlusIcon, ShieldIcon, XIcon } from '../icons';

const PASSWORD_MIN = 8;
const PASSWORD_MAX = 64;
const SESSION_TTL_MIN = 1;
const SESSION_TTL_MAX = 365;

function normalizeDomain(value: string): string | null {
  const clean = value.trim().replace(/^@+/, '').toLowerCase();
  if (!clean) return null;
  if (!clean.includes('.') || /\s/.test(clean)) {
    throw new Error('Домен должен выглядеть как example.com');
  }
  return clean;
}

function numberInRange(value: string, min: number, max: number, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function SystemInstanceSettings() {
  const [settings, setSettings] = useState<InstanceSettings | null>(null);
  const [draft, setDraft] = useState<InstanceSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [domainDraft, setDomainDraft] = useState('');
  const [domainError, setDomainError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokeNotice, setRevokeNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .adminSettings()
      .then((result) => {
        if (cancelled) return;
        setSettings(result.settings);
        setDraft(result.settings);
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

  if (loading) {
    return <div className="settings-loading"><IconSpinner className="spin" /> Загружаю…</div>;
  }

  if (!settings || !draft) {
    return (
      <div className="admin-empty">
        <strong>Параметры недоступны</strong>
        <p>{error ?? 'Не удалось загрузить настройки инсталляции.'}</p>
      </div>
    );
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);

  function patchDraft(patch: Partial<InstanceSettings>): void {
    setNotice(null);
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }

  function addDomain(): void {
    if (!draft) return;
    setDomainError(null);
    let next: string | null = null;
    try {
      next = normalizeDomain(domainDraft);
    } catch (err) {
      setDomainError(err instanceof Error ? err.message : 'Некорректный домен');
      return;
    }
    if (!next) return;
    if (draft.registration.allowedDomains.includes(next)) {
      setDomainDraft('');
      return;
    }
    patchDraft({
      registration: { allowedDomains: [...draft.registration.allowedDomains, next] },
    });
    setDomainDraft('');
  }

  function removeDomain(domain: string): void {
    if (!draft) return;
    patchDraft({
      registration: {
        allowedDomains: draft.registration.allowedDomains.filter((item) => item !== domain),
      },
    });
  }

  async function save(): Promise<void> {
    if (!draft) return;
    setError(null);
    setNotice(null);
    const passwordMinLength = numberInRange(
      String(draft.security.passwordMinLength),
      PASSWORD_MIN,
      PASSWORD_MAX,
      PASSWORD_MIN,
    );
    const sessionTtlDays = numberInRange(
      String(draft.security.sessionTtlDays),
      SESSION_TTL_MIN,
      SESSION_TTL_MAX,
      30,
    );
    setSaving(true);
    try {
      const result = await api.saveAdminSettings({
        registration: { allowedDomains: draft.registration.allowedDomains },
        organizationCreation: draft.organizationCreation,
        security: { passwordMinLength, sessionTtlDays },
      });
      setSettings(result.settings);
      setDraft(result.settings);
      setNotice('Параметры сохранены');
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSaving(false);
    }
  }

  async function revokeOthers(): Promise<void> {
    setError(null);
    setRevokeNotice(null);
    setRevoking(true);
    try {
      const result = await api.revokeOtherSessions();
      setRevokeNotice(
        result.sessionsRevoked > 0
          ? `Завершено сессий: ${result.sessionsRevoked}`
          : 'Других активных сессий нет',
      );
    } catch (err) {
      setError(describeError(err));
    } finally {
      setRevoking(false);
    }
  }

  return (
    <section className="admin-section admin-settings">
      <div className="admin-section-head">
        <h2>Параметры инсталляции</h2>
        <span className="grow" />
        {notice && <span className="admin-settings-status ok">{notice}</span>}
        <button className="btn primary" onClick={() => { void save(); }} disabled={!dirty || saving}>
          {saving ? 'Сохраняю…' : 'Сохранить'}
        </button>
      </div>

      {error && <div className="form-error settings-error">{error}</div>}

      <div className="admin-settings-grid">
        <section className="admin-card">
          <header className="admin-card-head">
            <h3>Доступ</h3>
            <p>Кто может создавать организации и с какой почтой можно регистрироваться.</p>
          </header>

          <label className="admin-field">
            <span>Создание организаций</span>
            <select
              aria-label="Создание организаций"
              value={draft.organizationCreation}
              onChange={(event) =>
                patchDraft({ organizationCreation: event.target.value as OrganizationCreation })
              }
            >
              <option value="everyone">Все пользователи</option>
              <option value="system_admins">Только администраторы Vault</option>
            </select>
            <small>Администраторы Vault могут создавать организации всегда.</small>
          </label>

          <div className="admin-field">
            <span>Домены для регистрации</span>
            <div className="admin-domain-input">
              <input
                value={domainDraft}
                onChange={(event) => {
                  setDomainDraft(event.target.value);
                  setDomainError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    addDomain();
                  }
                }}
                placeholder="example.com"
                aria-label="Домен для регистрации"
              />
              <button className="btn" type="button" onClick={addDomain} disabled={!domainDraft.trim()}>
                <PlusIcon /> Добавить
              </button>
            </div>
            {domainError && <small className="admin-field-error">{domainError}</small>}
            {draft.registration.allowedDomains.length > 0 ? (
              <ul className="admin-domain-list">
                {draft.registration.allowedDomains.map((domain) => (
                  <li key={domain} className="admin-domain-chip">
                    <span>@{domain}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => removeDomain(domain)}
                      aria-label={`Удалить домен ${domain}`}
                    >
                      <XIcon />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <small className="admin-field-hint">
                Список пуст — регистрация открыта для любой почты.
              </small>
            )}
          </div>
        </section>

        <section className="admin-card">
          <header className="admin-card-head">
            <h3>Безопасность</h3>
            <p>Требования к паролям и срок жизни сессий.</p>
          </header>

          <label className="admin-field">
            <span>Минимальная длина пароля</span>
            <input
              type="number"
              aria-label="Минимальная длина пароля"
              min={PASSWORD_MIN}
              max={PASSWORD_MAX}
              value={draft.security.passwordMinLength}
              onChange={(event) =>
                patchDraft({
                  security: {
                    ...draft.security,
                    passwordMinLength: Number.parseInt(event.target.value, 10) || 0,
                  },
                })
              }
            />
            <small>От {PASSWORD_MIN} до {PASSWORD_MAX} символов. Действует для новых паролей.</small>
          </label>

          <label className="admin-field">
            <span>Срок жизни сессии, дней</span>
            <input
              type="number"
              aria-label="Срок жизни сессии"
              min={SESSION_TTL_MIN}
              max={SESSION_TTL_MAX}
              value={draft.security.sessionTtlDays}
              onChange={(event) =>
                patchDraft({
                  security: {
                    ...draft.security,
                    sessionTtlDays: Number.parseInt(event.target.value, 10) || 0,
                  },
                })
              }
            />
            <small>От {SESSION_TTL_MIN} до {SESSION_TTL_MAX} дней. Применяется к новым сессиям.</small>
          </label>

          <div className="admin-card-foot">
            <button className="btn" onClick={() => { void revokeOthers(); }} disabled={revoking}>
              <ShieldIcon /> {revoking ? 'Завершаю…' : 'Завершить другие сессии'}
            </button>
            {revokeNotice && <small className="admin-settings-status">{revokeNotice}</small>}
          </div>
        </section>
      </div>
    </section>
  );
}
