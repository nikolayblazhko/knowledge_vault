import { useEffect, useState, type ReactNode } from 'react';
import { api, describeError } from '../api';
import type { SearchResult } from '../types';
import { PagesIcon, SearchIcon } from '../icons';

type Props = {
  vaultId: string;
  folders: string[];
  onOpen: (path: string) => void;
};

function pageName(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.md$/i, '');
}

function Snippet({ text }: { text: string }) {
  const parts = text.split(/(<<|>>)/g);
  const nodes: ReactNode[] = [];
  let highlighted = false;
  parts.forEach((part, index) => {
    if (part === '<<') {
      highlighted = true;
      return;
    }
    if (part === '>>') {
      highlighted = false;
      return;
    }
    if (!part) return;
    nodes.push(highlighted ? <mark key={index}>{part}</mark> : part);
  });
  return <>{nodes}</>;
}

export function SearchPage({ vaultId, folders, onOpen }: Props) {
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'note' | 'instruction'>('all');
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      setResults(null);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      api
        .search(vaultId, text, folder)
        .then((response) => {
          if (!cancelled) setResults(response.results);
        })
        .catch((err) => {
          if (!cancelled) {
            setResults([]);
            setError(describeError(err));
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [vaultId, query, folder]);

  return (
    <div className="knowledge-page search-page">
      <div className="knowledge-head">
        <div className="knowledge-crumbs">
          <SearchIcon /> База знаний <span>/</span> Поиск
        </div>
        <div className="knowledge-title-row">
          <div>
            <h1>Поиск</h1>
            <p>Поиск по заголовкам и тексту всех страниц текущего репозитория.</p>
          </div>
        </div>
      </div>

      <div className="search-page-form">
        <label className="search-page-input">
          <SearchIcon />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Например: обновление UserGate, HSM, токены…"
          />
          {loading && <span className="search-page-spinner">…</span>}
        </label>
        <div className="search-page-folders">
          <button
            className={folder === '' ? 'filter-chip active' : 'filter-chip'}
            onClick={() => setFolder('')}
          >
            Везде
          </button>
          {folders.map((value) => (
            <button
              key={value}
              className={folder === value ? 'filter-chip active' : 'filter-chip'}
              onClick={() => setFolder(folder === value ? '' : value)}
            >
              {value}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="form-error">{error}</div>}

      {query.trim().length < 2 ? (
        <div className="search-page-empty">
          <SearchIcon />
          <strong>Введите минимум два символа</strong>
          <p>Поиск идёт по заголовкам и тексту заметок. Можно ограничить папкой.</p>
        </div>
      ) : loading && results === null ? (
        <div className="knowledge-loading">Ищу по базе…</div>
      ) : results && results.length === 0 ? (
        <div className="search-page-empty">
          <SearchIcon />
          <strong>Ничего не найдено</strong>
          <p>Попробуйте другой запрос или снимите фильтр по папке.</p>
        </div>
      ) : results ? (
        <SearchResults
          results={results}
          folder={folder}
          typeFilter={typeFilter}
          onTypeFilter={setTypeFilter}
          onOpen={onOpen}
        />
      ) : null}
    </div>
  );
}

function SearchResults({
  results,
  folder,
  typeFilter,
  onTypeFilter,
  onOpen,
}: {
  results: SearchResult[];
  folder: string;
  typeFilter: 'all' | 'note' | 'instruction';
  onTypeFilter: (value: 'all' | 'note' | 'instruction') => void;
  onOpen: (path: string) => void;
}) {
  const filtered = results.filter((result) => {
    const isInstruction = result.type === 'instruction' || result.type === 'route';
    if (typeFilter === 'instruction') return isInstruction;
    if (typeFilter === 'note') return !isInstruction;
    return true;
  });

  return (
    <>
      <div className="search-page-type-filter">
        <button className={typeFilter === 'all' ? 'filter-chip active' : 'filter-chip'} onClick={() => onTypeFilter('all')}>
          Все
        </button>
        <button className={typeFilter === 'note' ? 'filter-chip active' : 'filter-chip'} onClick={() => onTypeFilter('note')}>
          Заметки
        </button>
        <button
          className={typeFilter === 'instruction' ? 'filter-chip active' : 'filter-chip'}
          onClick={() => onTypeFilter('instruction')}
        >
          Инструкции
        </button>
      </div>
      <div className="search-page-count">
        Найдено: {filtered.length}
        {folder ? ` · папка «${folder}»` : ''}
      </div>
      {filtered.length === 0 ? (
        <div className="search-page-empty">
          <SearchIcon />
          <strong>В этом типе ничего не найдено</strong>
          <p>Снимите фильтр типа или измените запрос.</p>
        </div>
      ) : (
        <div className="search-page-results">
          {filtered.map((result) => (
            <button className="search-page-result" key={result.path} onClick={() => onOpen(result.path)}>
              <span className="search-page-result-icon">
                <PagesIcon />
              </span>
              <span className="search-page-result-body">
                <strong>{result.title || pageName(result.path)}</strong>
                <small>{result.path}</small>
                {result.snippet && (
                  <span className="search-page-snippet">
                    <Snippet text={result.snippet} />
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
