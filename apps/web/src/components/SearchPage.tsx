import { useEffect, useState, type ReactNode } from 'react';
import { api, describeError } from '../api';
import type { SearchResult } from '../types';
import { BookIcon, PagesIcon, SearchIcon } from '../icons';
import { TERMS } from '../i18n';

type Scope = 'current' | 'organization';

type Props = {
  vaultId: string;
  vaultName: string;
  workspaceId: string;
  folders: string[];
  query: string;
  onQueryChange: (query: string) => void;
  onOpen: (vaultId: string, path: string) => void;
};

function pageName(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.md$/i, '');
}

function Snippet({ text }: { text: string }) {
  // Plain-text snippets: drop inline markdown markers the index preserves.
  const plain = text.replace(/\*\*/g, '').replace(/`/g, '');
  const parts = plain.split(/(<<|>>)/g);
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

export function SearchPage({
  vaultId,
  vaultName,
  workspaceId,
  folders,
  query,
  onQueryChange,
  onOpen,
}: Props) {
  const [scope, setScope] = useState<Scope>('current');
  const [folder, setFolder] = useState('');
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setScope('current');
    setFolder('');
    setResults(null);
    setError(null);
  }, [vaultId]);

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
      const request =
        scope === 'organization'
          ? api.searchWorkspace(workspaceId, text)
          : api.search(vaultId, text);
      request
        .then((response) => {
          if (cancelled) return;
          setResults(
            response.results.map((result) =>
              scope === 'organization'
                ? result
                : { ...result, vaultId, vaultName },
            ),
          );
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
  }, [vaultId, vaultName, workspaceId, query, scope]);

  const changeScope = (next: Scope) => {
    if (next === scope) return;
    setScope(next);
    setResults(null);
    setError(null);
  };

  return (
    <div className="knowledge-page search-page">
      <div className="knowledge-head">
        <div className="knowledge-crumbs">
          <SearchIcon /> База знаний <span>/</span> Поиск
        </div>
        <div className="knowledge-title-row">
          <div>
            <h1>Поиск</h1>
            <p>
              {scope === 'organization'
                ? `Поиск по заголовкам и тексту всех ${TERMS.repositoryPluralGenitive} ${TERMS.organizationGenitive}.`
                : `Поиск по заголовкам и тексту всех страниц текущего ${TERMS.repositoryGenitive}.`}
            </p>
          </div>
        </div>
      </div>

      <div className="search-page-scope" role="group" aria-label="Область поиска">
        <button
          className={scope === 'current' ? 'filter-chip active' : 'filter-chip'}
          aria-pressed={scope === 'current'}
          onClick={() => changeScope('current')}
        >
          Текущий {TERMS.repositoryLower}
        </button>
        <button
          className={scope === 'organization' ? 'filter-chip active' : 'filter-chip'}
          aria-pressed={scope === 'organization'}
          onClick={() => changeScope('organization')}
        >
          Вся {TERMS.organizationLower}
        </button>
      </div>

      <div className="search-page-form">
        <label className="search-page-input">
          <SearchIcon />
          <input
            autoFocus
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Например: обновление UserGate, HSM, токены…"
          />
          {loading && <span className="search-page-spinner">…</span>}
        </label>
        {scope === 'current' && (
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
        )}
      </div>

      {error && <div className="form-error">{error}</div>}

      {query.trim().length < 2 ? (
        <div className="search-page-empty">
          <SearchIcon />
          <strong>Введите минимум два символа</strong>
          <p>
            {scope === 'organization'
              ? `Поиск идёт по заголовкам и тексту заметок всех ${TERMS.repositoryPluralGenitive} ${TERMS.organizationGenitive}.`
              : 'Поиск идёт по заголовкам и тексту заметок. Можно ограничить папкой.'}
          </p>
        </div>
      ) : loading && results === null ? (
        <div className="knowledge-loading">Ищу по базе…</div>
      ) : results && results.length === 0 ? (
        <div className="search-page-empty">
          <SearchIcon />
          <strong>Ничего не найдено</strong>
          <p>
            {scope === 'organization'
              ? 'Попробуйте другой запрос.'
              : 'Попробуйте другой запрос или снимите фильтр по папке.'}
          </p>
        </div>
      ) : results ? (
        <SearchResults
          results={results}
          scope={scope}
          folder={folder}
          onOpen={onOpen}
        />
      ) : null}
    </div>
  );
}

function SearchResults({
  results,
  scope,
  folder,
  onOpen,
}: {
  results: SearchResult[];
  scope: Scope;
  folder: string;
  onOpen: (vaultId: string, path: string) => void;
}) {
  const visible =
    scope === 'current' && folder
      ? results.filter(
          (result) => result.path === folder || result.path.startsWith(`${folder}/`),
        )
      : results;

  const groups: { vaultId: string; vaultName: string; items: SearchResult[] }[] = [];
  for (const result of visible) {
    const vaultId = result.vaultId ?? '';
    const vaultName = result.vaultName ?? TERMS.repository;
    let group = groups.find((entry) => entry.vaultId === vaultId);
    if (!group) {
      group = { vaultId, vaultName, items: [] };
      groups.push(group);
    }
    group.items.push(result);
  }

  return (
    <>
      <div className="search-page-count">
        Найдено: {visible.length}
        {folder ? ` · папка «${folder}»` : ''}
        {scope === 'organization' && groups.length > 0
          ? ` · ${TERMS.repositoryPluralGenitive}: ${groups.length}`
          : ''}
      </div>
      {visible.length === 0 ? (
        <div className="search-page-empty">
          <SearchIcon />
          <strong>Ничего не найдено</strong>
          <p>
            {folder
              ? 'В выбранной папке ничего не найдено. Снимите фильтр по папке.'
              : 'Попробуйте другой запрос.'}
          </p>
        </div>
      ) : (
        groups.map((group) => (
          <div className="search-page-group" key={group.vaultId || group.vaultName}>
            <div className="search-page-group-head">
              <BookIcon />
              <span>{group.vaultName}</span>
              <span className="search-page-group-count">{group.items.length}</span>
            </div>
            <div className="search-page-results">
              {group.items.map((result) => (
                <button
                  className="search-page-result"
                  key={`${result.vaultId ?? ''}:${result.path}`}
                  onClick={() => onOpen(result.vaultId ?? '', result.path)}
                >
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
          </div>
        ))
      )}
    </>
  );
}
