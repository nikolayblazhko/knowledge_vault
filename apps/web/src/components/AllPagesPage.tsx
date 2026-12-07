import { ListSkeleton } from './Skeletons';
import { useMemo, useState } from 'react';
import type { PageSummary } from '../types';
import { PagesIcon, PlusIcon, SearchIcon } from '../icons';
import { formatDateTime, pluralNotes } from '../utils';

type Props = {
  pages: PageSummary[];
  folders: string[];
  loading: boolean;
  folder: string;
  onFolder: (folder: string) => void;
  onOpen: (path: string) => void;
  onCreate: () => void;
};

function pageName(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.md$/i, '');
}

function readingTime(words: number): string {
  return `${Math.max(1, Math.round(words / 200))} мин`;
}

export function AllPagesPage({
  pages,
  folders,
  loading,
  folder,
  onFolder,
  onOpen,
  onCreate,
}: Props) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'note' | 'instruction'>('all');

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return pages.filter((page) => {
      if (folder && page.path !== folder && !page.path.startsWith(`${folder}/`)) return false;
      const isInstruction = page.type === 'instruction' || page.type === 'route';
      if (typeFilter === 'instruction' && !isInstruction) return false;
      if (typeFilter === 'note' && isInstruction) return false;
      if (!needle) return true;
      return page.path.toLowerCase().includes(needle) || page.title.toLowerCase().includes(needle);
    });
  }, [pages, folder, query, typeFilter]);

  return (
    <div className="knowledge-page all-pages-page">
      <div className="knowledge-head">
        <div className="knowledge-crumbs">
          <PagesIcon /> База знаний <span>/</span> Все страницы
        </div>
        <div className="knowledge-title-row">
          <div>
            <h1>Все страницы</h1>
            <p>
              {pages.length} {pluralNotes(pages.length)} · {folders.length} разделов
            </p>
          </div>
          <div className="knowledge-actions">
            <button className="btn primary" onClick={onCreate}>
              <PlusIcon /> Новая страница
            </button>
          </div>
        </div>
      </div>

      <div className="all-pages-toolbar">
        <label className="all-pages-search">
          <SearchIcon />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Фильтр по названию или пути…"
          />
        </label>
        <div className="all-pages-types">
          <button
            className={typeFilter === 'all' ? 'filter-chip active' : 'filter-chip'}
            onClick={() => setTypeFilter('all')}
          >
            Все
          </button>
          <button
            className={typeFilter === 'note' ? 'filter-chip active' : 'filter-chip'}
            onClick={() => setTypeFilter('note')}
          >
            Заметки
          </button>
          <button
            className={typeFilter === 'instruction' ? 'filter-chip active' : 'filter-chip'}
            onClick={() => setTypeFilter('instruction')}
          >
            Инструкции
          </button>
        </div>
        <div className="all-pages-folders">
          <button
            className={folder === '' ? 'filter-chip active' : 'filter-chip'}
            onClick={() => onFolder('')}
          >
            Все
          </button>
          {folders.map((value) => (
            <button
              key={value}
              className={folder === value ? 'filter-chip active' : 'filter-chip'}
              onClick={() => onFolder(value)}
            >
              {value}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <ListSkeleton />
      ) : filtered.length === 0 ? (
        <div className="knowledge-empty">
          {pages.length === 0
            ? 'В репозитории пока нет заметок.'
            : 'По этому фильтру ничего не найдено.'}
        </div>
      ) : (
        <div className="all-pages-list">
          <div className="all-pages-head">
            <span>Страница</span>
            <span>Папка</span>
            <span>Обновлено</span>
            <span>Чтение</span>
          </div>
          {filtered.map((page) => (
            <button key={page.path} className="all-pages-row" onClick={() => onOpen(page.path)}>
              <span className={`all-pages-title${page.type === 'instruction' || page.type === 'route' ? ' is-instruction' : ''}`}>
                <PagesIcon />
                <span>
                  <strong>{page.title || pageName(page.path)}</strong>
                  <small>{page.path}</small>
                </span>
              </span>
              <span className="all-pages-folder">{page.path.includes('/') ? page.path.split('/')[0] : 'Корень'}</span>
              <span className="all-pages-date">{formatDateTime(page.updatedAt)}</span>
              <span className="all-pages-time">{readingTime(page.words)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
