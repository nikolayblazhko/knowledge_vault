import { useEffect, useState } from 'react';
import type { InstructionSummary } from '../types';
import type { InstructionProgress } from '../instructionProgress';
import { RefreshIcon, RouteIcon } from '../icons';

type Props = {
  instructions: InstructionSummary[];
  progress: InstructionProgress;
  loading: boolean;
  onOpenPage: (path: string) => void;
  onEdit: (instruction: InstructionSummary) => void;
  onCreate: () => void;
  onToggleStep: (instructionPath: string, stepPath: string, done: boolean) => void;
  onReset: (instructionPath: string) => void;
  onRefresh: () => void;
};

function doneSteps(route: InstructionSummary, progress: InstructionProgress): Set<string> {
  return new Set(progress[route.path] ?? []);
}

function progressOf(route: InstructionSummary, progress: InstructionProgress): number {
  if (route.steps.length === 0) return 0;
  return Math.round((doneSteps(route, progress).size / route.steps.length) * 100);
}

export function InstructionsPage({
  instructions,
  progress,
  loading,
  onOpenPage,
  onEdit,
  onCreate,
  onToggleStep,
  onReset,
  onRefresh,
}: Props) {
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const selected = instructions.find((instruction) => instruction.path === selectedPath) ?? null;

  useEffect(() => {
    if (selectedPath && !instructions.some((instruction) => instruction.path === selectedPath)) {
      setSelectedPath(null);
    }
  }, [instructions, selectedPath]);

  if (selected) {
    const doneSet = doneSteps(selected, progress);
    const done = doneSet.size;
    const next = selected.steps.find((step) => !doneSet.has(step.path));
    return (
      <div className="knowledge-page">
        <div className="knowledge-head">
          <button className="route-back" onClick={() => setSelectedPath(null)}>
            ← Все инструкции
          </button>
          <div className="knowledge-crumbs">
            <RouteIcon /> База знаний <span>/</span> Инструкции <span>/</span> {selected.title}
          </div>
          <div className="knowledge-title-row">
            <div>
              <h1>{selected.title}</h1>
              <p>{selected.description || `${selected.steps.length} шагов · ${done} выполнено`}</p>
            </div>
            <div className="knowledge-actions">
              {next ? (
                <button className="btn primary" onClick={() => onOpenPage(next.path)}>
                  Продолжить → {next.title}
                </button>
              ) : (
                <span className="collection-done">Все шаги выполнены</span>
              )}
              <button className="btn" onClick={() => onEdit(selected)}>
                Редактировать инструкцию
              </button>
              <button className="btn" onClick={() => onReset(selected.path)}>
                Сбросить прогресс
              </button>
            </div>
          </div>
        </div>

        <div className="route-progress">
          <span style={{ width: `${selected.steps.length ? (done / selected.steps.length) * 100 : 0}%` }} />
        </div>
        <div className="route-progress-label">
          {done} из {selected.steps.length} шагов выполнено
        </div>

        <div className="route-steps">
          {selected.steps.map((step, index) => {
            const isDone = doneSet.has(step.path);
            return (
              <div className={isDone ? 'route-step done' : 'route-step'} key={step.path}>
                <input
                  type="checkbox"
                  className="route-step-check"
                  checked={isDone}
                  onChange={(event) => onToggleStep(selected.path, step.path, event.target.checked)}
                  aria-label={`Отметить шаг «${step.title}»`}
                />
                <button className="route-step-open" onClick={() => onOpenPage(step.path)}>
                  <span className={isDone ? 'route-step-number done' : 'route-step-number'}>
                    {isDone ? '✓' : index + 1}
                  </span>
                  <span className="route-step-body">
                    <strong>{step.label || step.title}</strong>
                    <small>{step.path}</small>
                  </span>
                  <span className="route-step-arrow">→</span>
                </button>
              </div>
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
          <RouteIcon /> База знаний <span>/</span> Инструкции
        </div>
        <div className="knowledge-title-row">
          <div>
            <h1>Инструкции</h1>
            <p>
              Пошаговые подборки страниц: онбординг, дежурство, обновление. Соберите инструкцию
              в нужном порядке и отмечайте выполненные шаги — прогресс сохранится в браузере.
            </p>
          </div>
          <div className="knowledge-actions">
            <button className="btn primary" onClick={onCreate}>
              <RouteIcon /> Новая инструкция
            </button>
            <button className="btn" onClick={onRefresh} disabled={loading}>
              <RefreshIcon /> Обновить
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="knowledge-loading">Загружаю инструкции…</div>
      ) : instructions.length === 0 ? (
        <div className="route-empty">
          <RouteIcon />
          <strong>Инструкций пока нет</strong>
          <p>
            Создайте первую инструкцию: выберите страницы, задайте порядок — остальное
            добавьте по ходу работы.
          </p>
          <button className="btn primary" onClick={onCreate}>
            <RouteIcon /> Создать инструкцию
          </button>
        </div>
      ) : (
        <div className="routes-grid">
          {instructions.map((instruction) => {
            const percent = progressOf(instruction, progress);
            const done = doneSteps(instruction, progress).size;
            return (
              <div className="route-card" key={instruction.path}>
                <div className="route-card-head">
                  <span className="collection-card-icon"><RouteIcon /></span>
                  <div>
                    <strong>{instruction.title}</strong>
                    <small>{instruction.steps.length} шагов · выполнено {done}</small>
                  </div>
                  <span className="route-progress-value">{percent}%</span>
                </div>
                {instruction.description && <p>{instruction.description}</p>}
                <div className="collection-progress">
                  <span style={{ width: `${percent}%` }} />
                </div>
                <div className="route-card-actions">
                  <button className="btn primary" onClick={() => setSelectedPath(instruction.path)}>
                    Открыть инструкцию
                  </button>
                  <button className="btn" onClick={() => onEdit(instruction)}>
                    <RouteIcon /> Изменить шаги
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
