import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Commit } from '../types';
import { XIcon } from '../icons';
import { initials, formatDateTime } from '../utils';

type Props = {
  vaultId: string;
  onClose: () => void;
};

export function HistoryPanel({ vaultId, onClose }: Props) {
  const [commits, setCommits] = useState<Commit[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .commits(vaultId, 60)
      .then((response) => {
        if (!cancelled) setCommits(response.commits);
      })
      .catch(() => {
        if (!cancelled) setCommits([]);
      });
    return () => {
      cancelled = true;
    };
  }, [vaultId]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <div
      className="drawer-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside className="drawer" aria-label="История коммитов">
        <div className="drawer-head">
          <div>
            <h2>История</h2>
            <p>Каждое сохранение — коммит в git</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <XIcon />
          </button>
        </div>

        <div className="drawer-body">
          {commits === null && <div className="drawer-state">Загружаю историю…</div>}
          {commits?.length === 0 && (
            <div className="drawer-state">Коммитов пока нет — сохраните первую заметку.</div>
          )}
          {commits?.map((commit) => (
            <div className="commit" key={commit.sha}>
              <span className="commit-avatar">{initials(commit.author)}</span>
              <div className="commit-main">
                <span className="commit-subject">{commit.subject}</span>
                <span className="commit-meta">
                  {commit.author} · {formatDateTime(commit.date)}
                </span>
              </div>
              <code className="commit-sha" title={commit.sha}>
                {commit.short}
              </code>
            </div>
          ))}
        </div>

        <div className="drawer-foot">
          <span>git log — полная история в вашем репозитории</span>
        </div>
      </aside>
    </div>
  );
}
