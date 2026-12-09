import { useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { AdminUser, AuditEntry, AuditQuery } from '../types';
import { AUDIT_ACTION_GROUPS, auditLabel, auditTone } from '../auditLabels';
import { formatDateTime } from '../utils';
import { IconSpinner } from '../icons';

const PAGE_SIZE = 30;

type Filters = {
  action: string;
  actorId: string;
  search: string;
  from: string;
  to: string;
};

const EMPTY_FILTERS: Filters = { action: '', actorId: '', search: '', from: '', to: '' };

function buildQuery(filters: Filters, cursor?: string): AuditQuery {
  return {
    limit: PAGE_SIZE,
    action: filters.action || undefined,
    actorId: filters.actorId || undefined,
    search: filters.search.trim() || undefined,
    from: filters.from || undefined,
    to: filters.to || undefined,
    cursor,
  };
}

export function SystemAuditLog() {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<Filters>(EMPTY_FILTERS);
  const [items, setItems] = useState<AuditEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .adminAudit(buildQuery(applied))
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setNextCursor(page.nextCursor);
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
  }, [applied]);

  useEffect(() => {
    let cancelled = false;
    api
      .adminUsers()
      .then(({ users: list }) => {
        if (!cancelled) setUsers(list);
      })
      .catch(() => {
        // Actor filter degrades to "all users"; the journal itself still loads.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function patch<K extends keyof Filters>(key: K, value: Filters[K]) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  function apply() {
    setExpanded(null);
    setApplied({ ...filters });
  }

  function reset() {
    setFilters(EMPTY_FILTERS);
    setExpanded(null);
    setApplied({ ...EMPTY_FILTERS });
  }

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await api.adminAudit(buildQuery(applied, nextCursor));
      setItems((current) => [...current, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <section className="system-settings audit-log">
      <h3>Аудит</h3>
      <p className="settings-hint">
        Журнал действий пользователей и администраторов. Записи доступны только администраторам
        системы и не редактируются.
      </p>

      <form
        className="audit-toolbar"
        onSubmit={(event) => {
          event.preventDefault();
          apply();
        }}
      >
        <label className="field audit-field-search">
          <span>Поиск</span>
          <input
            value={filters.search}
            onChange={(event) => patch('search', event.target.value)}
            placeholder="Действие, объект или email"
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span>Категория</span>
          <select value={filters.action} onChange={(event) => patch('action', event.target.value)}>
            {AUDIT_ACTION_GROUPS.map((group) => (
              <option key={group.value || 'all'} value={group.value}>
                {group.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Пользователь</span>
          <select value={filters.actorId} onChange={(event) => patch('actorId', event.target.value)}>
            <option value="">Все пользователи</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name} · {user.email}
              </option>
            ))}
          </select>
        </label>
        <label className="field audit-field-date">
          <span>С даты</span>
          <input
            type="date"
            value={filters.from}
            onChange={(event) => patch('from', event.target.value)}
          />
        </label>
        <label className="field audit-field-date">
          <span>По дату</span>
          <input
            type="date"
            value={filters.to}
            onChange={(event) => patch('to', event.target.value)}
          />
        </label>
        <div className="audit-toolbar-actions">
          <button className="btn primary" type="submit">
            Найти
          </button>
          <button className="btn" type="button" onClick={reset}>
            Сбросить
          </button>
        </div>
      </form>

      {error && <div className="form-error settings-error system-settings-message">{error}</div>}

      {loading ? (
        <div className="settings-loading">
          <IconSpinner className="spin" /> Загружаю…
        </div>
      ) : items.length === 0 ? (
        <div className="audit-empty">
          <strong>Событий нет</strong>
          <p>Измените фильтры или дождитесь первых действий пользователей.</p>
        </div>
      ) : (
        <>
          <div className="audit-list-head">
            <span>
              Событий: {items.length}
              {nextCursor ? '+' : ''}
            </span>
            <button className="btn" type="button" onClick={() => setApplied({ ...applied })}>
              Обновить
            </button>
          </div>
          <div className="audit-list">
            {items.map((entry) => (
              <article
                className={`audit-row${expanded === entry.id ? ' is-open' : ''}`}
                key={entry.id}
              >
                <button
                  className="audit-row-head"
                  type="button"
                  aria-expanded={expanded === entry.id}
                  onClick={() => setExpanded(expanded === entry.id ? null : entry.id)}
                >
                  <span className={`audit-chip ${auditTone(entry.action)}`}>
                    {auditLabel(entry.action)}
                  </span>
                  <span className="audit-actor">
                    <strong>{entry.actorName ?? 'Система'}</strong>
                    <small>{entry.actorEmail ?? entry.ip ?? '—'}</small>
                  </span>
                  <span className="audit-entity">
                    {entry.workspaceName ?? entry.entity ?? '—'}
                  </span>
                  <time className="audit-time" dateTime={entry.createdAt}>
                    {formatDateTime(entry.createdAt)}
                  </time>
                </button>
                {expanded === entry.id && (
                  <div className="audit-detail">
                    <dl className="audit-facts">
                      <div>
                        <dt>Событие</dt>
                        <dd>
                          <code>{entry.action}</code>
                        </dd>
                      </div>
                      <div>
                        <dt>Объект</dt>
                        <dd>{entry.entity ?? '—'}</dd>
                      </div>
                      <div>
                        <dt>Организация</dt>
                        <dd>{entry.workspaceName ?? '—'}</dd>
                      </div>
                      <div>
                        <dt>IP</dt>
                        <dd>{entry.ip ?? '—'}</dd>
                      </div>
                      <div>
                        <dt>Клиент</dt>
                        <dd className="audit-ua">{entry.ua ?? '—'}</dd>
                      </div>
                    </dl>
                    <pre className="audit-meta">{JSON.stringify(entry.meta, null, 2)}</pre>
                  </div>
                )}
              </article>
            ))}
          </div>
          {nextCursor && (
            <div className="audit-more">
              <button
                className="btn"
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore}
              >
                {loadingMore ? 'Загружаю…' : 'Показать ещё'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
