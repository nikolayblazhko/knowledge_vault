import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { SearchResult } from '../types';
import { SearchIcon } from '../icons';

type Props = {
  vaultId: string;
  onClose: () => void;
  onOpen: (path: string) => void;
};

export function SearchOverlay({ vaultId, onClose, onOpen }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      setResults(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = window.setTimeout(() => {
      api
        .search(vaultId, text)
        .then((response) => setResults(response.results))
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query, vaultId]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'Enter' && results?.[0]) onOpen(results[0].path);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [results, onOpen, onClose]);

  return (
    <div
      className="search-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="search-panel" role="dialog" aria-modal="true" aria-label="Поиск по заметкам">
        <div className="search-input-row">
          <SearchIcon />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Поиск по заметкам…"
            spellCheck={false}
          />
          <kbd>esc</kbd>
        </div>

        <div className="search-results">
          {loading && <div className="search-state">Ищу…</div>}
          {!loading && results === null && (
            <div className="search-state">Введите минимум два символа</div>
          )}
          {!loading && results?.length === 0 && (
            <div className="search-state">Ничего не найдено</div>
          )}
          {results?.map((result) => (
            <button
              key={result.path}
              className="search-result"
              onClick={() => {
                onOpen(result.path);
                onClose();
              }}
            >
              <span className="result-title">{result.title}</span>
              <span className="result-path">{result.path}</span>
              {result.snippet && (
                <span className="result-snippet">
                  <Highlight text={result.snippet} />
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="search-foot">
          <span>↑↓ — навигация (M1)</span>
          <span>↵ — открыть</span>
          <span>esc — закрыть</span>
        </div>
      </div>
    </div>
  );
}

function Highlight({ text }: { text: string }) {
  const parts = text.split(/<<|>>/);
  return (
    <>
      {parts.map((part, index) =>
        part === '' ? null : index % 2 === 1 ? (
          <mark key={index}>{part}</mark>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}
