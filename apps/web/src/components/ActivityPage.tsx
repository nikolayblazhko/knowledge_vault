import type { ActivityCommit } from '../types';
import { ListSkeleton } from './Skeletons';
import { HistoryIcon, RefreshIcon } from '../icons';
import { decodeGitPath, formatDateTime, initials } from '../utils';
import { TERMS } from '../i18n';

type Props = {
  commits: ActivityCommit[];
  loading: boolean;
  onOpen: (path: string) => void;
  onRefresh: () => void;
  onOpenHistory: () => void;
};

const STATUS_LABELS: Record<string, string> = {
  A: 'добавлен',
  M: 'изменён',
  D: 'удалён',
  R: 'переименован',
  C: 'скопирован',
};

export function ActivityPage({ commits, loading, onOpen, onRefresh, onOpenHistory }: Props) {
  return (
    <div className="knowledge-page">
      <div className="knowledge-head">
        <div className="knowledge-crumbs">
          <HistoryIcon /> База знаний <span>/</span> Недавние изменения
        </div>
        <div className="knowledge-title-row">
          <div>
            <h1>Недавние изменения</h1>
            <p>Коммиты текущего {TERMS.repositoryGenitive}: кто, когда и что изменил.</p>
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
        <ListSkeleton />
      ) : commits.length === 0 ? (
        <div className="knowledge-empty">В {TERMS.repositoryPlural} пока нет коммитов.</div>
      ) : (
        <div className="activity-list">
          {commits.map((commit) => (
            <div className="activity-page-row" key={commit.sha}>
              <span className="activity-avatar">{initials(commit.author)}</span>
              <span className="activity-page-main">
                <strong>{decodeGitPath(commit.subject)}</strong>
                <small>
                  {commit.author} · {formatDateTime(commit.date)}
                </small>
              </span>
              <span className="activity-sha mono">{commit.short}</span>
              {commit.files.length > 0 && (
                <div className="activity-files">
                  {commit.files.slice(0, 6).map((file) => {
                    const path = decodeGitPath(file.path);
                    return (
                      <button
                        key={`${file.status}:${path}`}
                        className={file.status === 'D' ? 'activity-file deleted' : 'activity-file'}
                        onClick={() => onOpen(path)}
                        disabled={file.status === 'D' || !/\.md$/i.test(path)}
                        title={`${STATUS_LABELS[file.status] ?? file.status}: ${path}`}
                      >
                        <span>{file.status}</span>
                        {path.split('/').pop()}
                      </button>
                    );
                  })}
                  {commit.files.length > 6 && <span className="activity-more">+{commit.files.length - 6}</span>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
