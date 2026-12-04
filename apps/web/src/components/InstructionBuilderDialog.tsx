import { useMemo, useState, type FormEvent } from 'react';
import type { PageSummary } from '../types';
import { IconSpinner, PagesIcon, PlusIcon, SearchIcon, XIcon } from '../icons';

type Props = {
  pages: PageSummary[];
  folders: string[];
  editing?: boolean;
  initialTitle?: string;
  initialDescription?: string;
  initialSteps?: PageSummary[];
  onClose: () => void;
  onCreate: (title: string, description: string, steps: PageSummary[]) => Promise<void>;
};

function pageName(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.md$/i, '');
}

export function InstructionBuilderDialog({
  pages,
  folders,
  editing = false,
  initialTitle = '',
  initialDescription = '',
  initialSteps = [],
  onClose,
  onCreate,
}: Props) {
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription);
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState('');
  const [steps, setSteps] = useState<PageSummary[]>(initialSteps);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  const selected = new Set(steps.map((step) => step.path));
  const available = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return pages
      .filter((page) => !selected.has(page.path))
      .filter((page) => !folder || page.path.startsWith(`${folder}/`))
      .filter(
        (page) =>
          !needle ||
          page.title.toLowerCase().includes(needle) ||
          page.path.toLowerCase().includes(needle),
      )
      .sort((left, right) => left.path.localeCompare(right.path, 'ru'));
  }, [pages, query, folder, selected]);

  function addStep(page: PageSummary) {
    setSteps((previous) => [...previous, page]);
  }

  function removeStep(path: string) {
    setSteps((previous) => previous.filter((step) => step.path !== path));
  }

  function moveStepTo(from: number, to: number) {
    setSteps((previous) => {
      if (from === to || from < 0 || from >= previous.length) return previous;
      const next = [...previous];
      const [item] = next.splice(from, 1);
      const target = from < to ? to - 1 : to;
      next.splice(Math.max(0, Math.min(next.length, target)), 0, item);
      return next;
    });
  }

  function moveStep(index: number, direction: -1 | 1) {
    setSteps((previous) => {
      const target = index + direction;
      if (target < 0 || target >= previous.length) return previous;
      const next = [...previous];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !title.trim() || steps.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      await onCreate(title.trim(), description.trim(), steps);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать инструкцию');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal instruction-builder" role="dialog" aria-modal="true" aria-label="Новая инструкция">
        <div className="modal-head">
          <div>
            <h2>{editing ? 'Редактировать инструкцию' : 'Новая инструкция'}</h2>
            <p>
              {editing
                ? 'Измените порядок шагов и описание. Остальной текст страницы сохранится.'
                : 'Соберите шаги из существующих страниц и задайте порядок.'}
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <XIcon />
          </button>
        </div>

        <form onSubmit={submit}>
          <div className="builder-meta">
            <label className="field">
              <span>Название</span>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Например, Обновление UserGate до 7.4"
                maxLength={120}
                autoFocus={!editing}
                disabled={editing}
                required
              />
            </label>
            <label className="field">
              <span>Описание</span>
              <input
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Коротко: для кого и зачем"
                maxLength={240}
              />
            </label>
          </div>

          <div className="builder-columns">
            <section className="builder-picker">
              <div className="builder-section-head">
                <strong>Страницы базы</strong>
                <span>{available.length}</span>
              </div>
              <label className="builder-search">
                <SearchIcon />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Найти страницу…"
                />
              </label>
              <div className="builder-folders">
                <button type="button" className={!folder ? 'filter-chip active' : 'filter-chip'} onClick={() => setFolder('')}>
                  Все
                </button>
                {folders.map((value) => (
                  <button
                    type="button"
                    key={value}
                    className={folder === value ? 'filter-chip active' : 'filter-chip'}
                    onClick={() => setFolder(folder === value ? '' : value)}
                  >
                    {value}
                  </button>
                ))}
              </div>
              <div className="builder-page-list">
                {available.length === 0 ? (
                  <div className="builder-empty">Ничего не найдено.</div>
                ) : (
                  available.map((page) => (
                    <button type="button" className="builder-page" key={page.path} onClick={() => addStep(page)}>
                      <PagesIcon />
                      <span>
                        <strong>{page.title || pageName(page.path)}</strong>
                        <small>{page.path}</small>
                      </span>
                      <PlusIcon />
                    </button>
                  ))
                )}
              </div>
            </section>

            <section className="builder-selected">
              <div className="builder-section-head">
                <strong>Шаги инструкции</strong>
                <span>{steps.length}</span>
              </div>
              {steps.length === 0 ? (
                <div className="builder-empty">Выберите страницы слева — они станут шагами по порядку.</div>
              ) : (
                <ol className="builder-steps">
                  {steps.map((step, index) => (
                    <li
                      key={step.path}
                      draggable
                      className={[
                        dragIndex === index ? 'dragging' : '',
                        dropIndex === index && dragIndex !== index ? 'drop-target' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      onDragStart={(event) => {
                        setDragIndex(index);
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('text/plain', step.path);
                      }}
                      onDragOver={(event) => {
                        event.preventDefault();
                        setDropIndex(index);
                      }}
                      onDragLeave={() => setDropIndex((current) => (current === index ? null : current))}
                      onDrop={(event) => {
                        event.preventDefault();
                        if (dragIndex !== null) moveStepTo(dragIndex, index);
                        setDragIndex(null);
                        setDropIndex(null);
                      }}
                      onDragEnd={() => {
                        setDragIndex(null);
                        setDropIndex(null);
                      }}
                    >
                      <span className="builder-drag" aria-hidden="true">⋮⋮</span>
                      <span className="builder-step-number">{index + 1}</span>
                      <span className="builder-step-body">
                        <strong>{step.title || pageName(step.path)}</strong>
                        <small>{step.path}</small>
                      </span>
                      <span className="builder-step-actions">
                        <button type="button" onClick={() => moveStep(index, -1)} disabled={index === 0} aria-label="Выше">↑</button>
                        <button type="button" onClick={() => moveStep(index, 1)} disabled={index === steps.length - 1} aria-label="Ниже">↓</button>
                        <button type="button" onClick={() => removeStep(step.path)} aria-label="Убрать">×</button>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          {error && <div className="form-error">{error}</div>}

          <div className="dialog-actions">
            <button type="button" className="btn" onClick={onClose} disabled={busy}>
              Отмена
            </button>
            <button className="btn primary" disabled={busy || !title.trim() || steps.length === 0}>
              {busy && <IconSpinner className="spin" />}
              {busy
                ? 'Сохраняю…'
                : editing
                  ? `Сохранить · ${steps.length}`
                  : `Создать инструкцию · ${steps.length}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
