import type { PageSummary } from '../types';
import { PagesIcon, StarIcon } from '../icons';
import { formatDateTime } from '../utils';

type Props = {
  pages: PageSummary[];
  favorites: string[];
  onOpen: (path: string) => void;
  onRemove: (path: string) => void;
  onBrowseAll: () => void;
};

function pageName(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.md$/i, '');
}

export function FavoritesPage({ pages, favorites, onOpen, onRemove, onBrowseAll }: Props) {
  const byPath = new Map(pages.map((page) => [page.path, page]));
  const items = favorites
    .map((path) => byPath.get(path) ?? null)
    .filter((page): page is PageSummary => Boolean(page));

  return (
    <div className="knowledge-page">
      <div className="knowledge-head">
        <div className="knowledge-crumbs">
          <StarIcon /> База знаний <span>/</span> Избранное
        </div>
        <div className="knowledge-title-row">
          <div>
            <h1>Избранное</h1>
            <p>Страницы, к которым вы возвращаетесь. Список хранится локально в браузере.</p>
          </div>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="favorites-empty">
          <StarIcon />
          <strong>Пока пусто</strong>
          <p>Откройте страницу и нажмите звёздочку в её панели, чтобы добавить сюда.</p>
          <button className="btn" onClick={onBrowseAll}>Все страницы</button>
        </div>
      ) : (
        <div className="favorites-list">
          {items.map((page) => (
            <div className="favorites-row" key={page.path}>
              <button className="favorites-main" onClick={() => onOpen(page.path)}>
                <span className="favorites-icon"><PagesIcon /></span>
                <span>
                  <strong>{page.title || pageName(page.path)}</strong>
                  <small>{page.path} · обновлено {formatDateTime(page.updatedAt)}</small>
                </span>
              </button>
              <button
                className="favorites-remove active"
                onClick={() => onRemove(page.path)}
                title="Убрать из избранного"
                aria-label="Убрать из избранного"
              >
                <StarIcon />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
