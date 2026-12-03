import type { ActivityCommit } from '../types';
import { HistoryIcon, RefreshIcon } from '../icons';
import { formatDateTime, initials } from '../utils';

type Props = {
  commits: ActivityCommit[];
  loading: boolean;
  onRefresh: () => void;
  onOpenHistory: () => void;
};

export function ActivityPage({ commits, loading, onRefresh, onOpenHistory }: Props) {
  return (
    <div className="knowledge-page">
      <div className="knowledge-head">
        <div className="knowledge-crumbs">
          <HistoryIcon /> База знаний <span>/</span> Недавние изменения
        </div>
        <div className="knowledge-title-row">
          <div>
            <h1>Недавние изменения</h1>
            <p>Коммиты текущего репозитория: кто, когда и что изменил.</p>
          </div>
          <div className="knowledge-actions">
            <button className="btn" onClick={onRefresh} disabled={loading}>
              <RefreshIcon /> Обновить
            </button>
            <button className="btn" onClick={onOpenHistory}>
              Вся история
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="knowledge-loading">Загружаю историю…</div>
      ) : commits.length === 0 ? (
        <div className="knowledge-empty">В репозитории пока нет коммитов.</div>
      ) : (
        <div className="activity-list">
          {commits.map((commit) => (
            <div className="activity-page-row" key={commit.sha}>
              <span className="activity-avatar">{initials(commit.author)}</span>
              <span className="activity-page-main">
                <strong>{commit.subject}</strong>
                <small>
                  {commit.author} · {formatDateTime(commit.date)}
                </small>
              </span>
              <span className="activity-sha mono">{commit.short}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
