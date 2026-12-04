import type { PageSummary } from '../types';
import { FolderIcon, PagesIcon } from '../icons';
import { formatDateTime, pluralNotes } from '../utils';

export type CollectionItem = {
  path: string;
  name: string;
  count: number;
  visited: number;
  updatedAt: string | null;
  nextPage: PageSummary | null;
};

type Props = {
  collections: CollectionItem[];
  loading: boolean;
  onOpenPage: (path: string) => void;
  onOpenCollection: (folder: string) => void;
};

export function CollectionsPage({ collections, loading, onOpenPage, onOpenCollection }: Props) {
  return (
    <div className="knowledge-page">
      <div className="knowledge-head">
        <div className="knowledge-crumbs">
          <FolderIcon /> База знаний <span>/</span> Коллекции
        </div>
        <div className="knowledge-title-row">
          <div>
            <h1>Коллекции</h1>
            <p>Папки базы знаний и прогресс: сколько страниц уже открыто. Это ориентир, а не оценка прочтения.</p>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="knowledge-loading">Загружаю коллекции…</div>
      ) : collections.length === 0 ? (
        <div className="knowledge-empty">В репозитории пока нет папок.</div>
      ) : (
        <div className="collections-grid">
          {collections.map((collection) => {
            const progress = collection.count
              ? Math.round((collection.visited / collection.count) * 100)
              : 0;
            return (
              <div className="collection-card" key={collection.path}>
                <div className="collection-card-head">
                  <span className="collection-card-icon"><FolderIcon /></span>
                  <div>
                    <strong>{collection.name}</strong>
                    <small>
                      {collection.count} {pluralNotes(collection.count)} · открыто {collection.visited}
                    </small>
                  </div>
                </div>
                <div className="collection-progress">
                  <span style={{ width: `${progress}%` }} />
                </div>
                <div className="collection-card-meta">
                  <span>{progress}%</span>
                  <span>
                    {collection.updatedAt
                      ? `обновлено ${formatDateTime(collection.updatedAt)}`
                      : 'нет страниц'}
                  </span>
                </div>
                <div className="collection-card-actions">
                  {collection.nextPage ? (
                    <button
                      className="btn primary"
                      onClick={() => onOpenPage(collection.nextPage!.path)}
                    >
                      Продолжить → {collection.nextPage.title}
                    </button>
                  ) : (
                    <span className="collection-done">Все страницы открыты</span>
                  )}
                  <button className="btn" onClick={() => onOpenCollection(collection.path)}>
                    <PagesIcon /> Все страницы
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
