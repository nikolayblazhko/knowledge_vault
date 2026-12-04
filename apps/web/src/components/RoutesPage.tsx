import { useEffect, useState } from 'react';
import type { RouteSummary } from '../types';
import { PagesIcon, RefreshIcon, RouteIcon } from '../icons';

type Props = {
  routes: RouteSummary[];
  visited: string[];
  loading: boolean;
  onOpenPage: (path: string) => void;
  onCreate: () => void;
  onRefresh: () => void;
};

function progressOf(route: RouteSummary, visited: Set<string>): number {
  if (route.steps.length === 0) return 0;
  return Math.round((route.steps.filter((step) => visited.has(step.path)).length / route.steps.length) * 100);
}

export function RoutesPage({ routes, visited, loading, onOpenPage, onCreate, onRefresh }: Props) {
  const visitedSet = new Set(visited);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const selected = routes.find((route) => route.path === selectedPath) ?? null;

  useEffect(() => {
    if (selectedPath && !routes.some((route) => route.path === selectedPath)) {
      setSelectedPath(null);
    }
  }, [routes, selectedPath]);

  if (selected) {
    const done = selected.steps.filter((step) => visitedSet.has(step.path)).length;
    const next = selected.steps.find((step) => !visitedSet.has(step.path));
    return (
      <div className="knowledge-page">
        <div className="knowledge-head">
          <button className="route-back" onClick={() => setSelectedPath(null)}>
            ← Все маршруты
          </button>
          <div className="knowledge-crumbs">
            <RouteIcon /> База знаний <span>/</span> Маршруты <span>/</span> {selected.title}
          </div>
          <div className="knowledge-title-row">
            <div>
              <h1>{selected.title}</h1>
              <p>{selected.description || `${selected.steps.length} шагов · ${done} открыто`}</p>
            </div>
            <div className="knowledge-actions">
              {next ? (
                <button className="btn primary" onClick={() => onOpenPage(next.path)}>
                  Продолжить → {next.title}
                </button>
              ) : (
                <span className="collection-done">Все шаги открыты</span>
              )}
              <button className="btn" onClick={() => onOpenPage(selected.path)}>
                Редактировать маршрут
              </button>
            </div>
          </div>
        </div>

        <div className="route-progress">
          <span style={{ width: `${selected.steps.length ? (done / selected.steps.length) * 100 : 0}%` }} />
        </div>
        <div className="route-progress-label">
          {done} из {selected.steps.length} шагов открыто
        </div>

        <div className="route-steps">
          {selected.steps.map((step, index) => {
            const isDone = visitedSet.has(step.path);
            return (
              <button className="route-step" key={step.path} onClick={() => onOpenPage(step.path)}>
                <span className={isDone ? 'route-step-number done' : 'route-step-number'}>
                  {isDone ? '✓' : index + 1}
                </span>
                <span className="route-step-body">
                  <strong>{step.label || step.title}</strong>
                  <small>{step.path}</small>
                </span>
                <span className="route-step-arrow">→</span>
              </button>
            );
          })}
        </div>

        {selected.missing.length > 0 && (
          <div className="route-missing">
            <strong>Ссылки без страниц</strong>
            {selected.missing.map((item) => (
              <span key={`${item.target}:${item.label ?? ''}`}>
                {item.label || item.target} <small>{item.target}</small>
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="knowledge-page">
      <div className="knowledge-head">
        <div className="knowledge-crumbs">
          <RouteIcon /> База знаний <span>/</span> Маршруты
        </div>
        <div className="knowledge-title-row">
          <div>
            <h1>Маршруты</h1>
            <p>
              Пошаговые подборки страниц: онбординг, дежурство, обновление. Соберите маршрут
              в нужном порядке — прогресс сохранится в браузере.
            </p>
          </div>
          <div className="knowledge-actions">
            <button className="btn primary" onClick={onCreate}>
              <RouteIcon /> Новый маршрут
            </button>
            <button className="btn" onClick={onRefresh} disabled={loading}>
              <RefreshIcon /> Обновить
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="knowledge-loading">Загружаю маршруты…</div>
      ) : routes.length === 0 ? (
        <div className="route-empty">
          <RouteIcon />
          <strong>Маршрутов пока нет</strong>
          <p>
            Создайте первый маршрут — мы добавим заготовку с frontmatter и шагами, останется
            только заменить ссылки.
          </p>
          <button className="btn primary" onClick={onCreate}>
            <RouteIcon /> Создать маршрут
          </button>
        </div>
      ) : (
        <div className="routes-grid">
          {routes.map((route) => {
            const progress = progressOf(route, visitedSet);
            const done = route.steps.filter((step) => visitedSet.has(step.path)).length;
            return (
              <div className="route-card" key={route.path}>
                <div className="route-card-head">
                  <span className="collection-card-icon"><RouteIcon /></span>
                  <div>
                    <strong>{route.title}</strong>
                    <small>{route.steps.length} шагов · открыто {done}</small>
                  </div>
                  <span className="route-progress-value">{progress}%</span>
                </div>
                {route.description && <p>{route.description}</p>}
                <div className="collection-progress">
                  <span style={{ width: `${progress}%` }} />
                </div>
                <div className="route-card-actions">
                  <button className="btn primary" onClick={() => setSelectedPath(route.path)}>
                    Открыть маршрут
                  </button>
                  <button className="btn" onClick={() => onOpenPage(route.path)}>
                    <PagesIcon /> Редактировать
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
