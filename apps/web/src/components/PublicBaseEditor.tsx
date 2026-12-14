import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, MouseEvent } from 'react';
import {
  api,
  ApiError,
  describeError,
  type PublicDoc,
  type PublicOwner,
  type PublicSection,
} from '../api';
import { CheckIcon, ExternalIcon, IconSpinner, PlusIcon, XIcon } from '../icons';
import type { Route } from '../router';

type Props = {
  workspaceSlug: string;
  vaultId: string;
  navigate: (route: Route, options?: { replace?: boolean }) => void;
};

type Busy = 'load' | 'save' | 'publish' | 'unpublish' | null;

function newSection(): PublicSection {
  return {
    id: crypto.randomUUID(),
    title: 'Новый раздел',
    description: '',
    notes: [],
  };
}

function move<T>(items: T[], from: number, to: number): T[] {
  if (to < 0 || to >= items.length) return items;
  const next = items.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Owner-facing builder: edit the draft, then publish it to visitors. */
export function PublicBaseEditor({ workspaceSlug, vaultId, navigate }: Props) {
  const [data, setData] = useState<PublicOwner | null>(null);
  const [doc, setDoc] = useState<PublicDoc>({ title: '', description: '', sections: [] });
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
    setData(next);
    setDoc(next.draft);
    setSlug(next.base.slug);
    setSaved(snapshot(next.draft, next.base.slug));
  };

  useEffect(() => {
    setBusy('load');
    setError(null);
    api
      .vaultPublic(vaultId)
      .then((next) => {
        if (!alive.current) return;
        apply(next);
      })
      .catch((err: unknown) => {
        if (alive.current) setError(describeError(err));
      })
      .finally(() => {
        if (alive.current) setBusy(null);
      });
  }, [vaultId]);

  const dirty = data !== null && snapshot(doc, slug) !== saved;

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const includedIds = useMemo(
    () => new Set(doc.sections.flatMap((section) => section.notes.map((note) => note.id))),
    [doc.sections],
  );

  const available = useMemo(
    () => (data ? data.notes.filter((note) => !includedIds.has(note.id)) : []),
    [data, includedIds],
  );

  const notesById = useMemo(() => {
    const map = new Map<string, { id: string; path: string; title: string }>();
    for (const note of data?.notes ?? []) map.set(note.id, note);
    return map;
  }, [data]);

  const leave = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    if (dirty && !window.confirm('Несохранённые изменения будут потеряны. Выйти?')) return;
    navigate({ kind: 'home' });
  };

  const patch = (next: Partial<PublicDoc>) => {
    setDoc((current) => ({ ...current, ...next }));
    setNotice(null);
  };

  const patchSection = (id: string, updater: (section: PublicSection) => PublicSection) => {
    setDoc((current) => ({
      ...current,
      sections: current.sections.map((section) => (section.id === id ? updater(section) : section)),
    }));
    setNotice(null);
  };

  const addNote = (sectionId: string, noteId: string) => {
    const note = notesById.get(noteId);
    if (!note) return;
    patchSection(sectionId, (section) => ({
      ...section,
      notes: [
        ...section.notes,
        { id: note.id, path: note.path, title: note.title, description: '' },
      ],
    }));
  };

  const persist = async (announce: boolean): Promise<PublicOwner> => {
    const next = await api.savePublicDraft(vaultId, {
      title: doc.title.trim(),
      description: doc.description.trim(),
      sections: doc.sections.map((section) => ({
        ...section,
        title: section.title.trim() || 'Без названия',
        description: section.description.trim(),
        notes: section.notes.map((note) => ({
          ...note,
          description: note.description.trim(),
        })),
      })),
      slug: slug.trim(),
    });
    apply(next);
    if (announce) setNotice('Черновик сохранён. Посетители пока не видят изменений.');
    return next;
  };

  const save = async () => {
    if (busy) return;
    setBusy('save');
    setError(null);
    setSlugError(null);
    try {
      await persist(true);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'slug_taken') {
        setSlugError('Этот адрес уже занят. Выберите другой.');
      } else {
        setError(describeError(err));
      }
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
      if (dirty) await persist(false);
      const next = await api.publishPublic(vaultId);
      apply(next);
      setNotice('База опубликована. Посетители видят эту версию.');
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'slug_taken') {
        setSlugError('Этот адрес уже занят. Выберите другой.');
      } else {
        setError(describeError(err));
      }
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const unpublish = async () => {
    if (busy) return;
    if (!window.confirm('Закрыть публичную базу? Посетители увидят «База не найдена».')) return;
    setBusy('unpublish');
    setError(null);
    try {
      const next = await api.unpublishPublic(vaultId);
      apply(next);
      setNotice('Публичная база закрыта. Черновик и опубликованная версия сохранены.');
    } catch (err: unknown) {
      setError(describeError(err));
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  if (busy === 'load' || !data) {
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
            <IconSpinner className="spin" /> Загружаю черновик…
          </div>
        )}
      </div>
    );
  }

  const published = data.base.hasPublished && data.base.enabled;
  const publicUrl = `/pub/${encodeURIComponent(data.base.slug)}`;
  const sections = doc.sections;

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
            Сохранить черновик
          </button>
          <button className="btn primary" onClick={publish} disabled={busy !== null || !doc.title.trim()}>
            {busy === 'publish' ? 'Публикую…' : 'Опубликовать'}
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
                value={doc.title}
                maxLength={120}
                placeholder="Например, База знаний команды"
                onChange={(event: ChangeEvent<HTMLInputElement>) => patch({ title: event.target.value })}
              />
            </label>
            <label className="field">
              <span>Описание для посетителей</span>
              <textarea
                rows={2}
                value={doc.description}
                maxLength={400}
                placeholder="О чём эта база и для кого она"
                onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
                  patch({ description: event.target.value })
                }
              />
            </label>
            <label className="field">
              <span>Адрес</span>
              <div className={`pbe-slug${slugError ? ' invalid' : ''}`}>
                <span>/pub/</span>
                <input
                  type="text"
                  value={slug}
                  spellCheck={false}
                  onChange={(event: ChangeEvent<HTMLInputElement>) => {
                    setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-'));
                    setSlugError(null);
                    setNotice(null);
                  }}
                />
              </div>
              <small className="pbe-hint">
                {slugError ?? 'Строчные латинские буквы, цифры и дефис. Адрес меняется после сохранения.'}
              </small>
            </label>
          </section>

          <div className="pbe-sections">
            {sections.map((section, index) => (
              <section className="pbe-sec" key={section.id}>
                <div className="pbe-sec-head">
                  <span className="pbe-sec-no">{String(index + 1).padStart(2, '0')}</span>
                  <div className="pbe-sec-fields">
                    <input
                      type="text"
                      value={section.title}
                      maxLength={80}
                      className="pbe-sec-title-input"
                      aria-label="Название раздела"
                      onChange={(event) =>
                        patchSection(section.id, (current) => ({
                          ...current,
                          title: event.target.value,
                        }))
                      }
                    />
                    <input
                      type="text"
                      value={section.description}
                      maxLength={200}
                      className="pbe-sec-desc-input"
                      placeholder="Короткое пояснение (необязательно)"
                      aria-label="Описание раздела"
                      onChange={(event) =>
                        patchSection(section.id, (current) => ({
                          ...current,
                          description: event.target.value,
                        }))
                      }
                    />
                  </div>
                  <div className="pbe-sec-tools">
                    <button
                      type="button"
                      className="pbe-icon-btn"
                      aria-label="Поднять раздел"
                      disabled={index === 0}
                      onClick={() => patch({ sections: move(sections, index, index - 1) })}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="pbe-icon-btn"
                      aria-label="Опустить раздел"
                      disabled={index === sections.length - 1}
                      onClick={() => patch({ sections: move(sections, index, index + 1) })}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="pbe-icon-btn danger"
                      aria-label="Удалить раздел"
                      onClick={() => {
                        if (
                          section.notes.length > 0 &&
                          !window.confirm(
                            `Удалить раздел «${section.title}»? Заметки останутся в базе, но скроются из неё.`,
                          )
                        ) {
                          return;
                        }
                        patch({ sections: sections.filter((item) => item.id !== section.id) });
                      }}
                    >
                      <XIcon />
                    </button>
                  </div>
                </div>

                {section.notes.length === 0 ? (
                  <p className="pbe-sec-empty">В разделе пока нет заметок.</p>
                ) : (
                  <ul className="pbe-note-list">
                    {section.notes.map((note, noteIndex) => {
                      const meta = notesById.get(note.id);
                      return (
                        <li className="pbe-note" key={note.id}>
                          <div className="pbe-note-main">
                            <span className="pbe-note-title">{note.title}</span>
                            <span className="pbe-note-path">{meta?.path ?? note.path}</span>
                          </div>
                          <div className="pbe-note-tools">
                            <button
                              type="button"
                              className="pbe-icon-btn"
                              aria-label="Выше"
                              disabled={noteIndex === 0}
                              onClick={() =>
                                patchSection(section.id, (current) => ({
                                  ...current,
                                  notes: move(current.notes, noteIndex, noteIndex - 1),
                                }))
                              }
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              className="pbe-icon-btn"
                              aria-label="Ниже"
                              disabled={noteIndex === section.notes.length - 1}
                              onClick={() =>
                                patchSection(section.id, (current) => ({
                                  ...current,
                                  notes: move(current.notes, noteIndex, noteIndex + 1),
                                }))
                              }
                            >
                              ↓
                            </button>
                            <button
                              type="button"
                              className="pbe-icon-btn danger"
                              aria-label="Убрать из базы"
                              onClick={() =>
                                patchSection(section.id, (current) => ({
                                  ...current,
                                  notes: current.notes.filter((item) => item.id !== note.id),
                                }))
                              }
                            >
                              <XIcon />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <div className="pbe-add-note">
                  <select
                    value=""
                    aria-label="Добавить заметку в раздел"
                    onChange={(event) => {
                      if (event.target.value) addNote(section.id, event.target.value);
                    }}
                  >
                    <option value="">
                      {available.length ? '+ Добавить заметку…' : 'Все заметки уже в базе'}
                    </option>
                    {available.map((note) => (
                      <option key={note.id} value={note.id}>
                        {note.title} — {note.path}
                      </option>
                    ))}
                  </select>
                </div>
              </section>
            ))}
          </div>

          <button
            type="button"
            className="btn pbe-add-section"
            onClick={() => patch({ sections: [...sections, newSection()] })}
          >
            <PlusIcon /> Добавить раздел
          </button>
        </main>

        <aside className="pbe-side">
          <div className="pbe-card">
            <h3>Публикация</h3>
            <span className={`pbe-status${published ? ' live' : ''}`}>
              <span className="pbe-status-dot" />
              {published
                ? 'Открыта для чтения'
                : data.base.hasPublished
                  ? 'Закрыта для чтения'
                  : 'Ещё не публиковалась'}
            </span>
            {data.base.hasPublished ? (
              <>
                <div className="pbe-url">
                  <a href={publicUrl} target="_blank" rel="noopener noreferrer">
                    {publicUrl}
                  </a>
                </div>
                <div className="pbe-side-actions">
                  <a
                    className="btn ghost"
                    href={publicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalIcon /> Открыть
                  </a>
                  {data.base.enabled && (
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={unpublish}
                      disabled={busy !== null}
                    >
                      Закрыть доступ
                    </button>
                  )}
                </div>
                <p className="pbe-hint">
                  Посетители видят последнюю опубликованную версию. Изменения черновика появятся
                  после нажатия «Опубликовать».
                </p>
              </>
            ) : (
              <p className="pbe-hint">
                Заполните название и добавьте заметки, затем нажмите «Опубликовать». Ссылка появится
                здесь.
              </p>
            )}
            {data.base.publishedAt && (
              <p className="pbe-hint">
                <CheckIcon /> Опубликовано{' '}
                {new Intl.DateTimeFormat('ru-RU', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                }).format(new Date(data.base.publishedAt))}
              </p>
            )}
          </div>

          <div className="pbe-card">
            <h3>
              Вне базы{' '}
              <span className="pbe-pool-count">
                {available.length}
              </span>
            </h3>
            <p className="pbe-hint">
              Эти заметки не видны посетителям. Добавляйте их через список в нужном разделе.
            </p>
            {available.length > 0 && (
              <ul className="pbe-pool">
                {available.map((note) => (
                  <li className="pbe-pool-item" key={note.id}>
                    <span>{note.title}</span>
                    <span>{note.path}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="pbe-card">
            <h3>Как это работает</h3>
            <p className="pbe-hint">
              Разделы и порядок заметок задаёте вы — структура репозитория на публичную базу не
              влияет. Заметки читаются из хранилища при каждом открытии, ссылки на скрытые заметки
              не работают.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

function snapshot(doc: PublicDoc, slug: string): string {
  return JSON.stringify({
    slug,
    title: doc.title,
    description: doc.description,
    sections: doc.sections.map((section) => ({
      id: section.id,
      title: section.title,
      description: section.description,
      notes: section.notes.map((note) => ({ id: note.id, path: note.path, title: note.title })),
    })),
  });
}
