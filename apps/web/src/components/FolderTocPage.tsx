import { useEffect, useState, type DragEvent } from 'react';
import { ApiError, api, describeError } from '../api';
import type { FolderToc } from '../types';
import { BookIcon, FolderIcon, IconSpinner, PencilIcon, PlusIcon, RefreshIcon } from '../icons';
import { formatDateTime, pluralRu } from '../utils';

type Props = {
  vaultId: string;
  path: string;
  onBack: () => void;
  onOpenNote: (path: string) => void;
  onCreateNote: (dir: string) => void;
  onDenied: (denied: boolean) => void;
};

export function FolderTocPage({
  vaultId,
  path,
  onBack,
  onOpenNote,
  onCreateNote,
  onDenied,
}: Props) {
  const [toc, setToc] = useState<FolderToc | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingMeta, setEditingMeta] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const response = await api.folderToc(vaultId, path);
      setToc(response.folderToc);
      setTitle(response.folderToc.title);
      setDescription(response.folderToc.description);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
        onDenied(true);
      } else {
        setError(describeError(err));
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaultId, path]);

  function patchLocal(next: Partial<FolderToc>) {
    setToc((current) => (current ? { ...current, ...next } : current));
  }

  function moveItem(from: number, to: number) {
    setToc((current) => {
      if (!current || current.sort !== 'manual') return current;
      const items = [...current.items];
      const [moved] = items.splice(from, 1);
      if (!moved) return current;
      items.splice(to, 0, moved);
      return { ...current, items };
    });
  }

  function onDrop(index: number, event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (dragIndex !== null) moveItem(dragIndex, index);
    setDragIndex(null);
    setDropIndex(null);
  }

  async function save() {
    if (!toc) return;
    setSaving(true);
    setError(null);
    try {
      const response = await api.saveFolderToc(vaultId, {
        path: toc.path,
        title: title.trim() || toc.title,
        description,
        sort: toc.sort,
        includeSubfolders: toc.includeSubfolders,
        showDescriptions: toc.showDescriptions,
        order: toc.items.map((item) => item.name),
        hidden: toc.items.filter((item) => !item.visible).map((item) => item.name),
      });
      setToc(response.folderToc);
      setTitle(response.folderToc.title);
      setDescription(response.folderToc.description);
      setEditingMeta(false);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSaving(false);
    }
  }

  const visible = toc?.items.filter((item) => item.visible) ?? [];
  const hidden = toc?.items.filter((item) => !item.visible) ?? [];

  return (
    <div className="folder-toc-page">
      <div className="folder-toc-head">
        <button className="route-back" onClick={onBack}>← Все страницы</button>
        <div className="knowledge-crumbs">
          <BookIcon /> База знаний <span>/</span> <b>{toc?.title ?? (path || 'Корень')}</b>
        </div>
        <div className="folder-toc-title-row">
          <span className="folder-toc-icon"><FolderIcon /></span>
          <div className="folder-toc-title">
            {editingMeta ? (
              <>
                <input
                  className="folder-toc-title-input"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  aria-label="Название папки"
                />
                <textarea
                  className="folder-toc-desc-input"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Описание папки"
                  aria-label="Описание папки"
                />
              </>
            ) : (
              <>
                <h1>{toc?.title ?? path}</h1>
                <p>{toc?.description || 'Описание папки пока не задано.'}</p>
              </>
            )}
          </div>
          <div className="folder-toc-actions">
            <button className="btn" onClick={() => setEditingMeta((value) => !value)}>
              <PencilIcon /> {editingMeta ? 'Готово' : 'Редактировать'}
            </button>
            <button className="btn" onClick={() => onCreateNote(path)}>
              <PlusIcon /> Заметка
            </button>
            <button className="btn primary" onClick={() => void save()} disabled={saving || loading}>
              {saving && <IconSpinner className="spin" />}
              Сохранить
            </button>
          </div>
        </div>
        <div className="folder-toc-meta">
          <span className="chip accent">{toc?.items.length ?? 0} страниц</span>
          <span className="chip">Порядок: {toc?.sort === 'manual' ? 'вручную' : toc?.sort === 'name' ? 'по имени' : 'по дате'}</span>
          {hidden.length > 0 && <span className="chip">{hidden.length} скрыто</span>}
        </div>
      </div>

      {error && <div className="form-error settings-error">{error}</div>}

      <div className="folder-toc-body">
        <section className="folder-toc-list-wrap">
          {loading ? (
            <div className="settings-loading"><IconSpinner className="spin" /> Загружаю оглавление…</div>
          ) : !toc || toc.items.length === 0 ? (
            <div className="route-empty">
              <BookIcon />
              <strong>В папке пока нет заметок</strong>
              <p>Создайте первую заметку — она автоматически появится в оглавлении.</p>
              <button className="btn primary" onClick={() => onCreateNote(path)}><PlusIcon /> Новая заметка</button>
            </div>
          ) : (
            <div className="folder-toc-table">
              <div className="folder-toc-row head">
                <span></span><span>Страница</span><span>Обновлено</span><span></span>
              </div>
              {toc.items.map((item, index) => (
                <div
                  key={item.path}
                  className={`folder-toc-row${item.visible ? '' : ' is-hidden'}${dragIndex === index ? ' dragging' : ''}${dropIndex === index ? ' drop' : ''}`}
                  draggable={toc.sort === 'manual'}
                  onDragStart={() => setDragIndex(index)}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDropIndex(index);
                  }}
                  onDragLeave={() => setDropIndex((current) => (current === index ? null : current))}
                  onDrop={(event) => onDrop(index, event)}
                  onDragEnd={() => { setDragIndex(null); setDropIndex(null); }}
                >
                  <span className="folder-toc-drag" title={toc.sort === 'manual' ? 'Перетащите, чтобы изменить порядок' : 'Сортировка задана автоматически'}>⠿</span>
                  <button className="folder-toc-note" onClick={() => onOpenNote(item.path)}>
                    <span className="folder-toc-num">{index + 1}</span>
                    <span className="folder-toc-note-text">
                      <strong>{item.title}</strong>
                      <small>{item.name}</small>
                      {toc.showDescriptions && item.description && <span>{item.description}</span>}
                    </span>
                  </button>
                  <span className="folder-toc-date">{item.updatedAt ? formatDateTime(item.updatedAt) : '—'}</span>
                  <button
                    className={`folder-toc-eye${item.visible ? '' : ' off'}`}
                    onClick={() => patchLocal({ items: toc.items.map((entry) => entry.path === item.path ? { ...entry, visible: !entry.visible } : entry) })}
                    title={item.visible ? 'Скрыть из оглавления' : 'Показать в оглавлении'}
                    aria-label={item.visible ? 'Скрыть из оглавления' : 'Показать в оглавлении'}
                  >
                    {item.visible ? '◉' : '○'}
                  </button>
                </div>
              ))}
              <div className="folder-toc-foot">
                <span className="sync-dot ok" />
                Оглавление обновляется автоматически. Новые заметки добавляются в конец.
              </div>
            </div>
          )}
        </section>

        <aside className="folder-toc-settings">
          <h2>Оглавление папки</h2>
          <p>Папка сама является инструкцией. Отдельные заметки-инструкции не нужны.</p>

          <label className="folder-toc-field">
            <span>Сортировка</span>
            <select
              value={toc?.sort ?? 'manual'}
              onChange={(event) => patchLocal({ sort: event.target.value as FolderToc['sort'] })}
            >
              <option value="manual">Вручную</option>
              <option value="name">По имени</option>
              <option value="updated">По дате</option>
            </select>
          </label>

          <label className="folder-toc-toggle">
            <span>Вложенные папки</span>
            <input
              type="checkbox"
              checked={toc?.includeSubfolders ?? false}
              onChange={(event) => patchLocal({ includeSubfolders: event.target.checked })}
            />
          </label>
          <label className="folder-toc-toggle">
            <span>Показывать описания</span>
            <input
              type="checkbox"
              checked={toc?.showDescriptions ?? true}
              onChange={(event) => patchLocal({ showDescriptions: event.target.checked })}
            />
          </label>

          <div className="folder-toc-info">Порядок, видимость и описание хранятся в скрытом <code>.folder.md</code> и коммитятся в git.</div>

          <div className="folder-toc-settings-actions">
            <button className="btn" onClick={() => void load()} disabled={loading || saving}>
              <RefreshIcon /> Обновить
            </button>
            <button className="btn primary" onClick={() => void save()} disabled={saving || loading}>
              {saving ? <IconSpinner className="spin" /> : null} Сохранить
            </button>
          </div>
          <small className="folder-toc-hint">
            Скрытых страниц: {hidden.length}. Они остаются в папке, но не попадают в оглавление.
          </small>
        </aside>
      </div>
    </div>
  );
}
