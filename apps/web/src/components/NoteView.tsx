import { lazy, Suspense, useMemo, type MouseEvent } from 'react';
import { renderMarkdown, stripFrontmatter } from '../markdown';
import type { Note } from '../types';
import { AlertIcon, BookIcon, HistoryIcon } from '../icons';
import { formatDateTime } from '../utils';
const MarkdownEditor = lazy(() =>
  import('../editor/MarkdownEditor').then((module) => ({ default: module.MarkdownEditor })),
);

type ViewMode = 'reading' | 'live' | 'source';

type Props = {
  vaultId: string;
  note: Note | null;
  mode: ViewMode;
  draft: string;
  dirty: boolean;
  saving: boolean;
  conflict: Note | null;
  hasNotes: boolean;
  onMode: (mode: ViewMode) => void;
  onDraft: (value: string) => void;
  onSave: (force?: boolean) => void;
  onReload: () => void;
  onWiki: (target: string) => void;
  onOpenNote: (path: string) => void;
  onHistory: () => void;
  onCreate: () => void;
};

export function NoteView({
  vaultId,
  note,
  mode,
  draft,
  dirty,
  saving,
  conflict,
  hasNotes,
  onMode,
  onDraft,
  onSave,
  onReload,
  onWiki,
  onOpenNote,
  onHistory,
  onCreate,
}: Props) {
  // While editing, the preview reflects unsaved changes (frontmatter is not rendered).
  const previewSource = dirty && draft ? stripFrontmatter(draft) : (note?.body ?? '');
  const html = useMemo(
    () => (note ? renderMarkdown(previewSource, note.path, vaultId) : ''),
    [note, previewSource, vaultId],
  );

  const words = useMemo(() => {
    const text = (draft || note?.body || '').trim();
    return text ? text.split(/\s+/).length : 0;
  }, [draft, note]);

  if (!note) {
    return (
      <div className="note-empty">
        <div className="empty-icon">
          <BookIcon width={26} height={26} />
        </div>
        <h2>{hasNotes ? 'Выберите заметку' : 'В репозитории пока нет заметок'}</h2>
        <p>
          {hasNotes
            ? 'Откройте файл в дереве слева или найдите заметку через поиск.'
            : 'Создайте первую заметку — она сразу станет коммитом в вашем репозитории.'}
        </p>
        {!hasNotes && (
          <button className="btn primary" onClick={onCreate}>
            Создать заметку
          </button>
        )}
      </div>
    );
  }

  const pathSegments = note.path.split('/');

  function handleContentClick(event: MouseEvent<HTMLElement>) {
    const anchor = (event.target as HTMLElement).closest('a');
    if (!anchor) return;
    const wiki = anchor.getAttribute('data-wiki');
    if (wiki) {
      event.preventDefault();
      onWiki(wiki);
      return;
    }
    const target = anchor.getAttribute('data-note');
    if (target) {
      event.preventDefault();
      onOpenNote(target);
      return;
    }
    if ((anchor.getAttribute('href') ?? '') === '#') event.preventDefault();
  }

  return (
    <div className="note-view">
      <div className="note-toolbar">
        <div className="note-path" title={note.path}>
          {pathSegments.slice(0, -1).map((segment) => (
            <span key={segment} className="path-seg">
              {segment}
              <span className="path-sep">/</span>
            </span>
          ))}
          <span className="path-current">{pathSegments[pathSegments.length - 1]}</span>
        </div>

        <div className="toolbar-actions">
          {dirty && <span className="dirty-pill">не сохранено</span>}
          <div className="mode-switch" role="group" aria-label="Режим редактора">
            <button
              className={mode === 'reading' ? 'active' : ''}
              aria-pressed={mode === 'reading'}
              onClick={() => onMode('reading')}
            >
              Чтение
            </button>
            <button
              className={mode === 'live' ? 'active' : ''}
              aria-pressed={mode === 'live'}
              onClick={() => onMode('live')}
              title="Живой предпросмотр: разметка скрыта вне активной строки"
            >
              Live
            </button>
            <button
              className={mode === 'source' ? 'active' : ''}
              aria-pressed={mode === 'source'}
              onClick={() => onMode('source')}
            >
              Source
            </button>
          </div>
          <button className="icon-btn" onClick={onHistory} title="История версий">
            <HistoryIcon />
          </button>
          <button
            className="btn primary"
            onClick={() => onSave()}
            disabled={!dirty || saving}
            title="Сохранить и закоммитить (⌘S)"
          >
            {saving ? 'Сохраняю…' : 'Сохранить'}
            <kbd>⌘S</kbd>
          </button>
        </div>
      </div>

      {conflict && (
        <div className="banner conflict">
          <AlertIcon />
          <span className="grow">
            Заметка изменилась в другом месте. Ваша версия не потеряна — выберите, что делать.
          </span>
          <button className="btn" onClick={onReload}>
            Загрузить с сервера
          </button>
          <button className="btn primary" onClick={() => onSave(true)}>
            Сохранить поверх
          </button>
        </div>
      )}

      <div className="note-scroll">
        <div className="note-wrap">
          <div className="note-meta">
            <span>Обновлено {formatDateTime(note.updatedAt)}</span>
            <span className="dot">·</span>
            <span>{words} слов</span>
            <span className="dot">·</span>
            <span className="mono">{note.blobSha.slice(0, 7)}</span>
          </div>

          {mode === 'reading' ? (
            <article
              className="markdown"
              onClick={handleContentClick}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          ) : (
            <Suspense fallback={<div className="editor-loading">Загружаю редактор…</div>}>
              <MarkdownEditor
                docKey={note.path}
                value={draft}
                mode={mode}
                onChange={onDraft}
              />
            </Suspense>
          )}

          <div className="editor-hint">
            {mode === 'reading'
              ? 'Переключитесь в Live или Source, чтобы править Markdown'
              : mode === 'live'
                ? '⌘S — сохранить и закоммитить · разметка видна только в строке с курсором'
                : '⌘S — сохранить и закоммитить · Esc — закрыть панели'}
          </div>
        </div>
      </div>
    </div>
  );
}
