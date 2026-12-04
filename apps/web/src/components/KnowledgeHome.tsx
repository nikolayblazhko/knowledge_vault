import type { PageSummary } from '../types';
import type { ReadingPosition } from '../readingPosition';
import { ClockIcon, FolderIcon, HomeIcon, PagesIcon, PlusIcon } from '../icons';
import { formatDateTime, pluralNotes } from '../utils';

export type CollectionSummary = {
  path: string;
  name: string;
  count: number;
};

type Props = {
  vaultName: string;
  pages: PageSummary[];
  collections: CollectionSummary[];
  latest: ReadingPosition | null;
  loading: boolean;
  onOpen: (path: string) => void;
  favorites: PageSummary[];
  onFavorites: () => void;
  onAllPages: () => void;
  onCreate: () => void;
  onCollection: (folder: string) => void;
};

function pageName(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.md$/i, '');
}

function readingTime(words: number): string {
  return `${Math.max(1, Math.round(words / 200))} мин`;
}

export function KnowledgeHome({
  vaultName,
  pages,
  collections,
  latest,
  loading,
  onOpen,
  favorites,
  onFavorites,
  onAllPages,
  onCreate,
  onCollection,
}: Props) {
  const recent = pages.slice(0, 6);
  const latestPage = latest ? pages.find((page) => page.path === latest.path) : null;
  const latestTitle = latestPage?.title || (latest ? pageName(latest.path) : '');

  return (
    <div className="knowledge-page">
      <div className="knowledge-head">
        <div className="knowledge-crumbs">
          <HomeIcon /> База знаний <span>/</span> Обзор
        </div>
        <div className="knowledge-title-row">
          <div>
            <h1>{vaultName}</h1>
            <p>Инструкции, runbook’и и решения команды. Начните с обзора или откройте каталог всех страниц.</p>
          </div>
          <div className="knowledge-actions">
            <button className="btn" onClick={onAllPages}>
              <PagesIcon /> Все страницы
            </button>
            <button className="btn primary" onClick={onCreate}>
              <PlusIcon /> Новая страница
            </button>
          </div>
        </div>
      </div>

      {latest && latestTitle && (
        <button className="knowledge-continue" onClick={() => onOpen(latest.path)}>
          <span className="knowledge-continue-icon">▸</span>
          <span className="knowledge-continue-body">
            <span className="knowledge-kicker">Продолжить чтение</span>
            <strong>{latestTitle}</strong>
            <small>
              {latest.heading ? `Раздел «${latest.heading}» · ` : ''}
              {formatDateTime(new Date(latest.updatedAt).toISOString())}
            </small>
          </span>
          <span className="knowledge-continue-arrow">→</span>
        </button>
      )}

      <div className="knowledge-columns">
        <section className="knowledge-main">
          <div className="knowledge-section-head">
            <h2>Разделы</h2>
            <span>{collections.length} разделов</span>
          </div>
          {collections.length === 0 ? (
            <div className="knowledge-empty">
              Папок пока нет. Создайте первую папку в дереве файлов.
            </div>
          ) : (
            <div className="knowledge-collections">
              {collections.slice(0, 6).map((collection) => (
                <button
                  key={collection.path}
                  className="knowledge-collection"
                  onClick={() => onCollection(collection.path)}
                >
                  <FolderIcon />
                  <span>
                    <strong>{collection.name}</strong>
                    <small>{collection.count} {pluralNotes(collection.count)}</small>
                  </span>
                  <em>→</em>
                </button>
              ))}
            </div>
          )}

          <div className="knowledge-section-head" style={{ marginTop: 30 }}>
            <h2>Недавно обновлено</h2>
            <button className="knowledge-link" onClick={onAllPages}>
              Все страницы →
            </button>
          </div>
          {loading ? (
            <div className="knowledge-loading">Загружаю страницы…</div>
          ) : recent.length === 0 ? (
            <div className="knowledge-empty">
              В репозитории пока нет заметок. Создайте первую страницу.
            </div>
          ) : (
            <div className="knowledge-recent">
              {recent.map((page) => (
                <button key={page.path} className="knowledge-recent-row" onClick={() => onOpen(page.path)}>
                  <span className="knowledge-recent-icon">
                    <PagesIcon />
                  </span>
                  <span className="knowledge-recent-body">
                    <strong>{page.title || pageName(page.path)}</strong>
                    <small>{page.path}</small>
                  </span>
                  <span className="knowledge-recent-meta">
                    <span>{readingTime(page.words)}</span>
                    <span>{formatDateTime(page.updatedAt)}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <aside className="knowledge-aside">
          {favorites.length > 0 && (
            <div className="knowledge-card">
              <div className="knowledge-card-title">Избранное</div>
              {favorites.slice(0, 4).map((page) => (
                <button className="knowledge-fav" key={page.path} onClick={() => onOpen(page.path)}>
                  <span>{page.title || pageName(page.path)}</span>
                  <em>→</em>
                </button>
              ))}
              <button className="knowledge-link" onClick={onFavorites}>
                Все избранные →
              </button>
            </div>
          )}
          <div className="knowledge-card">
            <div className="knowledge-card-title">База в цифрах</div>
            <div className="knowledge-stat">
              <strong>{pages.length}</strong>
              <span>{pluralNotes(pages.length)}</span>
            </div>
            <div className="knowledge-stat">
              <strong>{collections.length}</strong>
              <span>разделов</span>
            </div>
            <div className="knowledge-stat">
              <strong>{pages.reduce((sum, page) => sum + (page.words || 0), 0).toLocaleString('ru-RU')}</strong>
              <span>слов</span>
            </div>
          </div>
          <div className="knowledge-card">
            <div className="knowledge-card-title">Как читать базу</div>
            <p className="knowledge-hint">
              Откройте «Все страницы», чтобы увидеть всё содержимое сразу. В заметке используйте
              оглавление и «Ссылки сюда», чтобы не потеряться.
            </p>
            <button className="knowledge-link" onClick={onAllPages}>
              Открыть каталог →
            </button>
          </div>
          <div className="knowledge-card knowledge-card-muted">
            <ClockIcon />
            <p>
              Время чтения считается по количеству слов. Место чтения сохраняется в браузере,
              если включено в настройках редактора.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
