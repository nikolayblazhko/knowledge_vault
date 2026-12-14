import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, MouseEvent } from 'react';
import { api, ApiError, describeError, type PublicOwner } from '../api';
import { CheckIcon, ExternalIcon, IconSpinner } from '../icons';
import type { Route } from '../router';

type Props = {
  workspaceSlug: string;
  vaultId: string;
  navigate: (route: Route, options?: { replace?: boolean }) => void;
};

type Busy = 'load' | 'save' | 'publish' | 'unpublish' | null;

function snapshot(title: string, description: string, slug: string): string {
  return JSON.stringify({ title, description, slug });
}

function formatMoment(value: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function pluralNotes(count: number): string {
  if (count % 10 === 1 && count % 100 !== 11) return `${count} заметка`;
  if (count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 10 || count % 100 >= 20)) {
    return `${count} заметки`;
  }
  return `${count} заметок`;
}

/** Owner settings for the public base: the whole repository is published. */
export function PublicBaseEditor({ vaultId, navigate }: Props) {
  const [base, setBase] = useState<PublicOwner['base'] | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [slug, setSlug] = useState('');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState<Busy>('load');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [slugError, setSlugError] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const apply = (next: PublicOwner) => {
    setBase(next.base);
    setTitle(next.base.title);
    setDescription(next.base.description);
    setSlug(next.base.slug);
    setSaved(snapshot(next.base.title, next.base.description, next.base.slug));
  };

  useEffect(() => {
    setBusy('load');
    setError(null);
    api
      .vaultPublic(vaultId)
      .then((next) => {
        if (alive.current) apply(next);
      })
      .catch((err: unknown) => {
        if (alive.current) setError(describeError(err));
      })
      .finally(() => {
        if (alive.current) setBusy(null);
      });
  }, [vaultId]);

  const dirty = base !== null && snapshot(title, description, slug) !== saved;

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const leave = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    if (dirty && !window.confirm('Несохранённые изменения будут потеряны. Выйти?')) return;
    navigate({ kind: 'home' });
  };

  const edited = () => {
    setError(null);
    setNotice(null);
    setSlugError(null);
  };

  const persist = async (): Promise<PublicOwner> => {
    const next = await api.savePublicBase(vaultId, {
      title: title.trim(),
      description: description.trim(),
      slug: slug.trim(),
    });
    apply(next);
    return next;
  };

  const handleError = (err: unknown) => {
    if (err instanceof ApiError && err.code === 'slug_taken') {
      setSlugError('Этот адрес уже занят. Выберите другой.');
    } else if (err instanceof ApiError && err.code === 'bad_slug') {
      setSlugError('Укажите адрес: латинские буквы, цифры и дефис.');
    } else {
      setError(describeError(err));
    }
  };

  const save = async () => {
    if (busy) return;
    if (!title.trim()) {
      setError('Укажите название публичной базы.');
      return;
    }
    setBusy('save');
    setError(null);
    setSlugError(null);
    try {
      const next = await persist();
      setNotice(next.base.enabled ? 'Сохранено. Изменения уже видны посетителям.' : 'Сохранено.');
    } catch (err: unknown) {
      handleError(err);
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const publish = async () => {
    if (busy) return;
    setBusy('publish');
    setError(null);
    setSlugError(null);
    try {
      if (dirty) await persist();
      const next = await api.publishPublic(vaultId);
      apply(next);
      setNotice('База опубликована. По ссылке доступен весь репозиторий.');
    } catch (err: unknown) {
      handleError(err);
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const unpublish = async () => {
    if (busy) return;
    if (!window.confirm('Скрыть публичную базу? Ссылка перестанет открываться у посетителей.')) return;
    setBusy('unpublish');
    setError(null);
    try {
      const next = await api.unpublishPublic(vaultId);
      setBase(next.base);
      setNotice('Публичная база скрыта. Заметки и настройки сохранены.');
    } catch (err: unknown) {
      setError(describeError(err));
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  if (busy === 'load' || !base) {
    return (
      <div className="pbe">
        <header className="pbe-bar">
          <div className="pbe-bar-left">
            <a className="pbe-back" href="/" onClick={leave}>
              ← Рабочее пространство
            </a>
          </div>
        </header>
        {error ? (
          <div className="pub-error">
            <h1>Не удалось открыть настройки</h1>
            <p>{error}</p>
            <a className="btn" href="/" onClick={leave}>
              На главную
            </a>
          </div>
        ) : (
          <div className="pbe-loading">
            <IconSpinner className="spin" /> Загружаю настройки…
          </div>
        )}
      </div>
    );
  }

  const publicUrl = `/pub/${encodeURIComponent(base.slug)}`;

  return (
    <div className="pbe">
      <header className="pbe-bar">
        <div className="pbe-bar-left">
          <a className="pbe-back" href="/" onClick={leave}>
            ← Рабочее пространство
          </a>
          <span className="pbe-crumb">/ Публичная база знаний</span>
        </div>
        <div className="pbe-bar-right">
          {dirty && <span className="pbe-dirty">Не сохранено</span>}
          <button className="btn" onClick={save} disabled={busy !== null || !dirty}>
            {busy === 'save' ? 'Сохраняю…' : 'Сохранить'}
          </button>
        </div>
      </header>

      <div className="pbe-body">
        <main className="pbe-main">
          {error && <div className="pbe-error form-error">{error}</div>}
          {notice && <div className="pbe-notice">{notice}</div>}

          <section className="pbe-card pbe-intro">
            <label className="field">
              <span>Название публичной базы</span>
              <input
                type="text"
                value={title}
                maxLength={120}
                placeholder="Например, База знаний команды"
                onChange={(event: ChangeEvent<HTMLInputElement>) => {
                  setTitle(event.target.value);
                  edited();
                }}
              />
            </label>
            <label className="field">
              <span>Описание для посетителей</span>
              <textarea
                rows={2}
                value={description}
                maxLength={400}
                placeholder="О чём эта база и для кого она"
                onChange={(event: ChangeEvent<HTMLTextAreaElement>) => {
                  setDescription(event.target.value);
                  edited();
                }}
              />
            </label>
            <label className="field">
              <span>Адрес</span>
              <div className={`pbe-slug${slugError ? ' invalid' : ''}`}>
                <span>/pub/</span>
                <input
                  type="text"
                  value={slug}
                  maxLength={40}
                  spellCheck={false}
                  onChange={(event: ChangeEvent<HTMLInputElement>) => {
                    setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-'));
                    edited();
                  }}
                />
              </div>
              <small className="pbe-hint">
                {slugError ?? 'Строчные латинские буквы, цифры и дефис. Адрес меняется после сохранения.'}
              </small>
            </label>
          </section>

          <section className="pbe-card">
            <h3>Что попадёт в базу</h3>
            <p className="pbe-hint">
              {pluralNotes(base.notesCount)} в{' '}
              {base.sectionsCount === 1 ? 'одном разделе' : `${base.sectionsCount} разделах`}.
              Публикуется весь репозиторий целиком.
            </p>
            <p className="pbe-hint">
              Разделы собираются из папок автоматически: заметки из корня попадают в «Обзор»,
              остальные — в раздел своей верхней папки. Порядок разделов — по алфавиту.
            </p>
            <p className="pbe-hint">
              Чтобы заметка исчезла из публичной базы, удалите её из репозитория или перенесите
              в другой репозиторий.
            </p>
          </section>
        </main>

        <aside className="pbe-side">
          <div className="pbe-card">
            <h3>Публикация</h3>
            <span className={`pbe-status${base.enabled ? ' live' : ''}`}>
              <span className="pbe-status-dot" />
              {base.enabled
                ? 'Открыта для чтения'
                : base.publishedAt
                  ? 'Закрыта для чтения'
                  : 'Ещё не публиковалась'}
            </span>
            {(base.enabled || base.publishedAt) && (
              <div className="pbe-url">
                <a href={publicUrl} target="_blank" rel="noopener noreferrer">
                  {publicUrl}
                </a>
              </div>
            )}
            <div className="pbe-side-actions">
              {base.enabled ? (
                <>
                  <a
                    className="btn ghost"
                    href={publicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalIcon /> Открыть
                  </a>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={unpublish}
                    disabled={busy !== null}
                  >
                    Снять с публикации
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn primary"
                  onClick={publish}
                  disabled={busy !== null || !title.trim()}
                >
                  {busy === 'publish'
                    ? 'Публикую…'
                    : base.publishedAt
                      ? 'Опубликовать снова'
                      : 'Опубликовать'}
                </button>
              )}
            </div>
            <p className="pbe-hint">
              {base.enabled
                ? 'Весь репозиторий доступен по ссылке без входа. Изменения в заметках и настройках видны посетителям сразу.'
                : base.publishedAt
                  ? 'Пока база закрыта, ссылка не открывается. При повторной публикации адрес сохранится.'
                  : 'Пока база не опубликована. После публикации по ссылке будет доступен весь репозиторий.'}
            </p>
            {base.publishedAt && (
              <p className="pbe-hint">
                <CheckIcon /> Опубликовано {formatMoment(base.publishedAt)}
              </p>
            )}
          </div>

          <div className="pbe-card">
            <h3>Как это работает</h3>
            <p className="pbe-hint">
              Публичная база — это репозиторий, доступный для чтения без входа. Разделы и порядок
              заметок отдельно не настраиваются: структура повторяет папки.
            </p>
            <p className="pbe-hint">
              Ссылки на заметки постоянные. Когда репозиторий закрыт, по ним открывается «База
              не найдена».
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
