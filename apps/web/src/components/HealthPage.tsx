import type { HealthReport } from '../types';
import { AlertIcon, PagesIcon, RefreshIcon, RouteIcon } from '../icons';

type Props = {
  health: HealthReport | null;
  loading: boolean;
  onOpen: (path: string) => void;
  onCreate: (target: string) => void;
  onRefresh: () => void;
};

export function HealthPage({ health, loading, onOpen, onCreate, onRefresh }: Props) {
  const counts = health?.counts;
  const totalIssues =
    (counts?.broken ?? 0) +
    (counts?.missingFiles ?? 0) +
    (counts?.instructionIssues ?? 0) +
    (counts?.orphans ?? 0);

  return (
    <div className="knowledge-page">
      <div className="knowledge-head">
        <div className="knowledge-crumbs">
          <AlertIcon /> База знаний <span>/</span> Состояние
        </div>
        <div className="knowledge-title-row">
          <div>
            <h1>Состояние базы</h1>
            <p>
              Проверка wiki-ссылок и связности. Это не ошибки git, а места, где база знаний
              теряет связь между страницами.
            </p>
          </div>
          <div className="knowledge-actions">
            <button className="btn" onClick={onRefresh} disabled={loading}>
              <RefreshIcon /> Обновить
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="knowledge-loading">Проверяю ссылки…</div>
      ) : !health ? (
        <div className="knowledge-empty">Не удалось получить отчёт.</div>
      ) : (
        <>
          <div className="health-summary">
            <div className="health-summary-card">
              <strong>{health.notes}</strong>
              <span>страниц проверено</span>
            </div>
            <div className={`health-summary-card${totalIssues > 0 ? ' warn' : ' good'}`}>
              <strong>{counts?.broken ?? 0}</strong>
              <span>битых ссылок</span>
            </div>
            <div className={`health-summary-card${(counts?.missingFiles ?? 0) > 0 ? ' warn' : ' good'}`}>
              <strong>{counts?.missingFiles ?? 0}</strong>
              <span>битых файлов</span>
            </div>
            <div className={`health-summary-card${(counts?.orphans ?? 0) > 0 ? ' warn' : ' good'}`}>
              <strong>{counts?.orphans ?? 0}</strong>
              <span>страниц без ссылок</span>
            </div>
          </div>

          {totalIssues === 0 ? (
            <div className="health-clean">
              <span>✓</span>
              <div>
                <strong>Ссылки в порядке</strong>
                <p>Все wiki-ссылки находят страницы, у каждой страницы есть входящие связи.</p>
              </div>
            </div>
          ) : (
            <div className="health-grid">
              <section>
                <div className="knowledge-section-head">
                  <h2>Битые ссылки</h2>
                  <span>{counts?.broken ?? 0}</span>
                </div>
                {health.brokenLinks.length === 0 ? (
                  <div className="knowledge-empty">Битых ссылок нет.</div>
                ) : (
                  <div className="health-list">
                    {health.brokenLinks.map((item) => (
                      <div className="health-row" key={item.target}>
                        <div className="health-row-main">
                          <strong className="health-target">{item.target}</strong>
                          <span>
                            {item.sources.length} {item.sources.length === 1 ? 'источник' : 'источников'}:
                          </span>
                        </div>
                        <div className="health-sources">
                          {item.sources.slice(0, 2).map((source) => (
                            <button key={source} onClick={() => onOpen(source)} title={source}>
                              {source.split('/').pop()?.replace(/\.md$/i, '')}
                            </button>
                          ))}
                          {item.sources.length > 2 && <span>+{item.sources.length - 2}</span>}
                          <button className="health-create" onClick={() => onCreate(item.target)}>
                            Создать
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section>
                <div className="knowledge-section-head">
                  <h2>Битые файлы и вложения</h2>
                  <span>{counts?.missingFiles ?? 0}</span>
                </div>
                {health.missingFiles.length === 0 ? (
                  <div className="knowledge-empty">Битых файлов нет.</div>
                ) : (
                  <div className="health-list">
                    {health.missingFiles.map((item) => (
                      <div className="health-row" key={item.target}>
                        <div className="health-row-main">
                          <strong className="health-target">{item.target}</strong>
                          <span>{item.kind === 'note' ? 'относительная ссылка на заметку' : 'вложение'}</span>
                        </div>
                        <div className="health-sources">
                          {item.sources.slice(0, 2).map((source) => (
                            <button key={source} onClick={() => onOpen(source)} title={source}>
                              {source.split('/').pop()?.replace(/\.md$/i, '')}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section>
                <div className="knowledge-section-head">
                  <h2>Инструкции</h2>
                  <span>{counts?.instructionIssues ?? 0}</span>
                </div>
                {health.instructionIssues.length === 0 ? (
                  <div className="knowledge-empty">Проверки инструкций в порядке.</div>
                ) : (
                  <div className="health-list">
                    {health.instructionIssues.map((item) => (
                      <button
                        className="health-page-row"
                        key={item.path}
                        onClick={() => onOpen(item.path)}
                      >
                        <RouteIcon />
                        <span>
                          <strong>{item.title}</strong>
                          <small>{item.issues.join(' · ')}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              <section>
                <div className="knowledge-section-head">
                  <h2>Страницы без ссылок</h2>
                  <span>{counts?.orphans ?? 0}</span>
                </div>
                {health.orphans.length === 0 ? (
                  <div className="knowledge-empty">Страниц без ссылок нет.</div>
                ) : (
                  <div className="health-list">
                    {health.orphans.map((item) => (
                      <button className="health-page-row" key={item.path} onClick={() => onOpen(item.path)}>
                        <PagesIcon />
                        <span>
                          <strong>{item.title || item.path.split('/').pop()?.replace(/\.md$/i, '')}</strong>
                          <small>{item.path}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
