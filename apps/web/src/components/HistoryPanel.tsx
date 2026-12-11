import { useCallback, useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { Commit } from '../types';
import { AlertIcon, XIcon } from '../icons';
import { decodeGitPath, formatDateTime, initials } from '../utils';

type Props = {
  vaultId: string;
  notePath: string | null;
  onClose: () => void;
  onRestored: (path: string) => void;
};

type Diff = { commit: Commit; patch: string };

export function HistoryPanel({ vaultId, notePath, onClose, onRestored }: Props) {
  const [scope, setScope] = useState<'note' | 'all'>(notePath ? 'note' : 'all');
  const [commits, setCommits] = useState<Commit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [diff, setDiff] = useState<Diff | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const loadCommits = useCallback(async () => {
    setCommits(null);
    setError(null);
    try {
      const response =
        scope === 'note' && notePath
          ? await api.noteHistory(vaultId, notePath)
          : await api.commits(vaultId, 60);
      setCommits(response.commits);
    } catch (err) {
      setError(describeError(err));
      setCommits([]);
    }
  }, [vaultId, scope, notePath]);

  useEffect(() => {
    void loadCommits();
  }, [loadCommits]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (diff) setDiff(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [diff, onClose]);

  async function openDiff(commit: Commit) {
    setLoadingDiff(true);
    setError(null);
    try {
      const response = await api.commitDiff(
        vaultId,
        commit.sha,
        scope === 'note' ? (notePath ?? undefined) : undefined,
      );
      setDiff({ commit: response.commit, patch: response.patch });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoadingDiff(false);
    }
  }

  async function restore() {
    if (!notePath || !diff) return;
    setRestoring(true);
    setError(null);
    try {
      await api.restoreNote(vaultId, notePath, diff.commit.sha);
      onRestored(notePath);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setRestoring(false);
    }
  }

  const canRestore = Boolean(notePath) && scope === 'note' && diff;

  return (
    <div
      className="drawer-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside className="drawer history-drawer" aria-label="История версий">
        <div className="drawer-head">
          <div className="drawer-title">
            {diff && (
              <button
                className="icon-btn"
                onClick={() => setDiff(null)}
                title="Назад к списку"
                aria-label="Назад"
              >
                ←
              </button>
            )}
            <div>
              <h2>{diff ? decodeGitPath(diff.commit.subject) : 'История'}</h2>
              <p>
                {diff
                  ? `${diff.commit.author} · ${formatDateTime(diff.commit.date)} · ${diff.commit.short}`
                  : 'Каждое сохранение — коммит в git'}
              </p>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
            <XIcon />
          </button>
        </div>

        {!diff && notePath && (
          <div className="history-tabs" role="tablist" aria-label="Область истории">
            <button
              role="tab"
              aria-selected={scope === 'note'}
              className={scope === 'note' ? 'active' : ''}
              onClick={() => setScope('note')}
            >
              Эта заметка
            </button>
            <button
              role="tab"
              aria-selected={scope === 'all'}
              className={scope === 'all' ? 'active' : ''}
              onClick={() => setScope('all')}
            >
              Весь vault
            </button>
          </div>
        )}

        {error && (
          <div className="banner error drawer-banner">
            <AlertIcon />
            <span className="grow">{error}</span>
          </div>
        )}

        {diff ? (
          <>
            <div className="diff-scroll">
              {diff.patch ? (
                <pre className="diff">
                  {diff.patch.split('\n').map((line, index) => (
                    <span key={index} className={diffLineClass(line)}>
                      {line || ' '}
                    </span>
                  ))}
                </pre>
              ) : (
                <div className="drawer-state">В этой версии нет изменений</div>
              )}
            </div>
            <div className="drawer-foot diff-actions">
              <span className="hint">Восстановление создаст новый коммит</span>
              {canRestore && (
                <button
                  className="btn primary"
                  onClick={() => void restore()}
                  disabled={restoring}
                >
                  {restoring ? 'Восстанавливаю…' : 'Восстановить версию'}
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="drawer-body">
            {commits === null && <div className="drawer-state">Загружаю историю…</div>}
            {commits?.length === 0 && (
              <div className="drawer-state">Коммитов пока нет — сохраните первую заметку.</div>
            )}
            {commits?.map((commit) => (
              <button className="commit" key={commit.sha} onClick={() => void openDiff(commit)}>
                <span className="commit-avatar">{initials(commit.author)}</span>
                <span className="commit-main">
                  <span className="commit-subject">{decodeGitPath(commit.subject)}</span>
                  <span className="commit-meta">
                    {commit.author} · {formatDateTime(commit.date)}
                  </span>
                </span>
                <code className="commit-sha">{commit.short}</code>
              </button>
            ))}
            {loadingDiff && <div className="drawer-state">Открываю diff…</div>}
          </div>
        )}
      </aside>
    </div>
  );
}

function diffLineClass(line: string): string {
  if (
    line.startsWith('diff --git') ||
    line.startsWith('index ') ||
    line.startsWith('+++') ||
    line.startsWith('---')
  ) {
    return 'diff-line meta';
  }
  if (line.startsWith('@@')) return 'diff-line hunk';
  if (line.startsWith('+')) return 'diff-line add';
  if (line.startsWith('-')) return 'diff-line del';
  return 'diff-line';
}
