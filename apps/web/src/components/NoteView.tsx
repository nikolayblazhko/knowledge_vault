import {
  lazy,
  Suspense,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
} from 'react';
import { describeError } from '../api';
import { renderMarkdown, stripFrontmatter } from '../markdown';
import type { Note } from '../types';
import {
  AlertIcon,
  BookIcon,
  ColumnsIcon,
  HistoryIcon,
  MoreIcon,
  PanelIcon,
  PaperclipIcon,
  RouteIcon,
  StarIcon,
  XIcon,
} from '../icons';
import { formatDateTime } from '../utils';
import { formatDraftTime, type StoredDraft } from '../drafts';
import {
  clearReadingPosition,
  readReadingPosition,
  writeReadingPosition,
  type ReadingPosition,
} from '../readingPosition';
import type { MarkdownEditorHandle } from '../editor/MarkdownEditor';
import type { MarkdownAction } from '../editor/formatActions';
import { MarkdownToolbar } from './MarkdownToolbar';
const MarkdownEditor = lazy(() =>
  import('../editor/MarkdownEditor').then((module) => ({ default: module.MarkdownEditor })),
);

export type ViewMode = 'reading' | 'live' | 'source';

type PageLink = { path: string; title: string };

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
  onRevealPath: (path: string) => void;
  onAttach: (file: File) => Promise<string>;
  wikiTargets: string[];
  wikiExists?: (target: string) => boolean;
  spellcheck: boolean;
  wikiAutocomplete: boolean;
  resumeReading?: boolean;
  savedAt: string | null;
  draftSavedAt: number | null;
  draftSaving?: boolean;
  recoveredDraft: StoredDraft | null;
  onRestoreDraft: () => void;
  onDiscardDraft: () => void;
  onRevert: () => void;
  jumpLine: number | null;
  onJumpHandled: () => void;
  onSplit?: () => void;
  splitActive?: boolean;
  panelOpen?: boolean;
  onTogglePanel?: () => void;
  saveError?: string | null;
  onRetrySave?: () => void;
  onClose?: () => void;
  previousPage?: PageLink | null;
  nextPage?: PageLink | null;
  favorite?: boolean;
  onToggleFavorite?: () => void;
  onMakeRoute?: () => void;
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
  onRevealPath,
  onAttach,
  wikiTargets,
  wikiExists,
  spellcheck,
  wikiAutocomplete,
  resumeReading = true,
  savedAt,
  draftSavedAt,
  draftSaving,
  recoveredDraft,
  onRestoreDraft,
  onDiscardDraft,
  onRevert,
  jumpLine,
  onJumpHandled,
  onSplit,
  splitActive,
  panelOpen,
  onTogglePanel,
  saveError,
  onRetrySave,
  onClose,
  previousPage,
  nextPage,
  favorite,
  onToggleFavorite,
  onMakeRoute,
}: Props) {
  // Render Markdown only when it is actually visible. In Live/Source the
  // editor is the only view, so re-parsing the whole note on every keystroke
  // just blocks typing.
  const html = useMemo(() => {
    if (!note || mode !== 'reading') return '';
    const source = dirty && draft ? stripFrontmatter(draft) : note.body;
    return renderMarkdown(source, note.path, vaultId);
  }, [note, draft, dirty, mode, vaultId]);

  useEffect(() => {
    const handler = (event: Event) => {
      const index = (event as CustomEvent<{ index: number }>).detail?.index ?? 0;
      if (mode === 'reading') {
        const headings = Array.from(
          articleRef.current?.querySelectorAll('h1, h2, h3, h4, h5, h6') ?? [],
        );
        if (
          headings[0] instanceof HTMLElement &&
          headings[0].tagName === 'H1' &&
          (headings[0].textContent ?? '').trim().toLowerCase() ===
            (note?.title ?? '').trim().toLowerCase()
        ) {
          headings.shift();
        }
        headings[index]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        editorRef.current?.goToHeading(index);
      }
    };

    window.addEventListener('vault:outline-jump', handler);
    return () => window.removeEventListener('vault:outline-jump', handler);
  }, [mode, note?.title]);

  const frontmatterOffset = useMemo(() => {
    const content = note?.content ?? '';
    const match = content.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
    return match ? match[0].split('\n').length - 1 : 0;
  }, [note]);

  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const [mdToolbarOpen, setMdToolbarOpen] = useState(
    () => localStorage.getItem('vault.mdToolbar') !== '0',
  );
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const readingScrollRef = useRef<HTMLElement | null>(null);
  const readingSaveTimerRef = useRef<number | null>(null);
  const userScrolledRef = useRef(false);
  const [resumePosition, setResumePosition] = useState<ReadingPosition | null>(null);

  useEffect(() => {
    localStorage.setItem('vault.mdToolbar', mdToolbarOpen ? '1' : '0');
  }, [mdToolbarOpen]);

  useEffect(() => {
    if (!moreOpen) return;
    const close = (event: globalThis.MouseEvent) => {
      if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [moreOpen]);

  useEffect(() => {
    if (mode !== 'reading') return;
    const article = articleRef.current;
    if (!article) return;

    for (const pre of article.querySelectorAll('pre')) {
      if (pre.querySelector('.code-copy')) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'code-copy';
      button.textContent = 'Копировать';
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        const code = pre.querySelector('code')?.textContent ?? pre.textContent ?? '';
        void navigator.clipboard.writeText(code);
        button.textContent = 'Скопировано';
        window.setTimeout(() => {
          button.textContent = 'Копировать';
        }, 1500);
      });
      pre.appendChild(button);
    }

    for (const anchor of article.querySelectorAll('a[href]')) {
      const href = anchor.getAttribute('href') ?? '';
      if (/^https?:\/\//i.test(href)) {
        anchor.setAttribute('target', '_blank');
        anchor.setAttribute('rel', 'noopener noreferrer');
      }
    }
  }, [html, mode]);

  useEffect(() => {
    if (mode !== 'reading') return;
    const article = articleRef.current;
    if (!article) return;
    for (const anchor of article.querySelectorAll<HTMLAnchorElement>('a.wikilink[data-wiki]')) {
      const target = anchor.getAttribute('data-wiki') ?? '';
      const exists = wikiExists ? wikiExists(target) : true;
      anchor.classList.toggle('missing', !exists);
      if (!exists) {
        anchor.title = `Создать страницу «${target}»`;
        anchor.setAttribute('aria-label', `Создать страницу «${target}»`);
      }
    }
  }, [html, mode, wikiExists]);

  useEffect(() => {
    if (!lightbox) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setLightbox(null);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [lightbox]);

  const deferredDraft = useDeferredValue(draft);
  const words = useMemo(() => {
    const text = (deferredDraft || note?.body || '').trim();
    return text ? text.split(/\s+/).length : 0;
  }, [deferredDraft, note]);

  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);

  useEffect(() => {
    setResumePosition(null);
    userScrolledRef.current = false;
    if (!note || mode !== 'reading' || !resumeReading) return;
    const saved = readReadingPosition(vaultId, note.path);
    if (saved && saved.scrollTop >= 80) setResumePosition(saved);
  }, [vaultId, note?.path, mode, resumeReading]);

  useEffect(() => {
    if (!note || mode !== 'reading' || !resumeReading) return;
    const root = rootRef.current;
    const container = root?.querySelector<HTMLElement>('.note-scroll') ?? null;
    if (!container) return;
    readingScrollRef.current = container;

    const savePosition = () => {
      if (container.scrollTop < 80) {
        clearReadingPosition(vaultId, note.path);
        return;
      }

      const headings = Array.from(container.querySelectorAll('h1, h2, h3, h4, h5, h6'));
      const threshold = container.getBoundingClientRect().top + 90;
      let current: Element | null = null;
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top <= threshold) current = heading;
        else break;
      }

      writeReadingPosition(vaultId, {
        path: note.path,
        heading: (current?.textContent ?? '').trim(),
        level: current ? Number(current.tagName.slice(1)) : 1,
        scrollTop: container.scrollTop,
        updatedAt: Date.now(),
      });
    };

    const onScroll = () => {
      userScrolledRef.current = true;
      setResumePosition(null);
      if (readingSaveTimerRef.current !== null) {
        window.clearTimeout(readingSaveTimerRef.current);
      }
      readingSaveTimerRef.current = window.setTimeout(savePosition, 250);
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
      if (readingSaveTimerRef.current !== null) {
        window.clearTimeout(readingSaveTimerRef.current);
        readingSaveTimerRef.current = null;
      }
      if (userScrolledRef.current) savePosition();
    };
  }, [vaultId, note?.path, mode, resumeReading]);

  function continueReading() {
    if (!resumePosition) return;
    const container = readingScrollRef.current;
    const headings = articleRef.current
      ? Array.from(articleRef.current.querySelectorAll('h1, h2, h3, h4, h5, h6'))
      : [];
    const wanted = resumePosition.heading.trim().toLowerCase();
    const target = headings.find(
      (heading) =>
        Number(heading.tagName.slice(1)) === resumePosition.level &&
        (heading.textContent ?? '').trim().toLowerCase() === wanted,
    );

    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (container) {
      container.scrollTo({ top: resumePosition.scrollTop, behavior: 'smooth' });
    }
    setResumePosition(null);
  }

  function dismissResume() {
    if (note) clearReadingPosition(vaultId, note.path);
    setResumePosition(null);
  }

  async function uploadAttachment(file: File): Promise<string> {
    if (file.size > 25 * 1024 * 1024) {
      throw new Error('Файл больше 25 МБ');
    }
    setUploading(true);
    setAttachError(null);
    try {
      return await onAttach(file);
    } finally {
      setUploading(false);
    }
  }

  async function attachFile(file: File | null | undefined) {
    if (!file) return;
    try {
      const markdown = await uploadAttachment(file);
      editorRef.current?.insertText(markdown);
    } catch (err) {
      setAttachError(describeError(err));
    }
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (mode === 'reading') return;
    if (Array.from(event.dataTransfer.types).includes('Files')) {
      event.preventDefault();
      setDragActive(true);
    }
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragActive(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (mode === 'reading') return;
    event.preventDefault();
    setDragActive(false);
    void attachFile(event.dataTransfer.files?.[0]);
  }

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
    const image = (event.target as HTMLElement).closest('img') as HTMLImageElement | null;
    if (image?.src) {
      event.preventDefault();
      setLightbox({ src: image.src, alt: image.alt });
      return;
    }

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
    <div className="note-view" ref={rootRef}>
      <div className="note-toolbar">
        <div className="note-path" title={note.path}>
          {pathSegments.slice(0, -1).map((segment, index) => {
            const folderPath = pathSegments.slice(0, index + 1).join('/');
            return (
              <button
                key={folderPath}
                className="path-seg path-link"
                onClick={() => onRevealPath(folderPath)}
                title="Показать в дереве"
              >
                {segment}
                <span className="path-sep">/</span>
              </button>
            );
          })}
          <span className="path-current">{pathSegments[pathSegments.length - 1]}</span>
        </div>

        <div className="toolbar-actions">
          {saving || draftSaving ? (
            <span className="save-status saving">Сохраняется…</span>
          ) : saveError ? (
            <span className="save-status error">Не удалось сохранить</span>
          ) : dirty ? (
            <span className="save-status dirty">Есть изменения</span>
          ) : savedAt ? (
            <span className="save-status ok">✓ Сохранено</span>
          ) : null}
          {draftSavedAt && dirty && !saving && !saveError && (
            <span className="save-status draft" title="Локальный черновик в браузере">
              ✓ Черновик сохранён · {formatDraftTime(draftSavedAt)}
            </span>
          )}
          {saveError && onRetrySave && (
            <button className="btn subtle" onClick={onRetrySave}>
              Повторить
            </button>
          )}
          {dirty && (
            <button className="btn subtle" onClick={onRevert} title="Вернуть версию с сервера">
              Отменить
            </button>
          )}
          {onMakeRoute && (
            <button
              className="icon-btn"
              onClick={onMakeRoute}
              title="Вставить каркас маршрута"
              aria-label="Вставить каркас маршрута"
            >
              <RouteIcon />
            </button>
          )}
          {onToggleFavorite && (
            <button
              className={favorite ? 'icon-btn favorite-btn active' : 'icon-btn favorite-btn'}
              onClick={onToggleFavorite}
              title={favorite ? 'Убрать из избранного' : 'Добавить в избранное'}
              aria-label={favorite ? 'Убрать из избранного' : 'Добавить в избранное'}
              aria-pressed={favorite}
            >
              <StarIcon />
            </button>
          )}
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
              Исходник
            </button>
          </div>

          <div className="note-more" ref={moreRef}>
            <button
              className={moreOpen ? 'icon-btn active' : 'icon-btn'}
              onClick={() => setMoreOpen((value) => !value)}
              title="Дополнительные действия"
              aria-label="Дополнительные действия"
              aria-expanded={moreOpen}
            >
              <MoreIcon />
            </button>
            {moreOpen && (
              <div className="note-more-menu">
                <button
                  onClick={() => {
                    setMoreOpen(false);
                    onHistory();
                  }}
                >
                  <HistoryIcon /> История версий
                </button>
                {mode !== 'reading' && (
                  <button
                    onClick={() => {
                      setMoreOpen(false);
                      fileInputRef.current?.click();
                    }}
                  >
                    <PaperclipIcon /> Прикрепить файл
                  </button>
                )}
                {onSplit && (
                  <button
                    onClick={() => {
                      setMoreOpen(false);
                      onSplit();
                    }}
                  >
                    <ColumnsIcon /> {splitActive ? 'Закрыть вторую панель' : 'Открыть в соседней панели'}
                  </button>
                )}
                {onTogglePanel && (
                  <button
                    onClick={() => {
                      setMoreOpen(false);
                      onTogglePanel();
                    }}
                  >
                    <PanelIcon /> {panelOpen ? 'Скрыть структуру' : 'Показать структуру'}
                  </button>
                )}
                <button
                  onClick={() => {
                    setMoreOpen(false);
                    void navigator.clipboard.writeText(note.path);
                  }}
                >
                  Копировать путь
                </button>
                {onClose && (
                  <button
                    onClick={() => {
                      setMoreOpen(false);
                      onClose();
                    }}
                  >
                    <XIcon /> Закрыть заметку
                  </button>
                )}
              </div>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            className="hidden-input"
            onChange={(event) => {
              void attachFile(event.target.files?.[0]);
              event.target.value = '';
            }}
          />

          <button
            className={dirty ? 'btn primary save-dirty' : 'btn primary'}
            onClick={() => onSave()}
            disabled={!dirty || saving}
            title="Сохранить и закоммитить (Ctrl+S)"
          >
            {saving ? 'Сохраняется…' : 'Сохранить'}
            <kbd>Ctrl+S</kbd>
          </button>
        </div>
      </div>

      {mode !== 'reading' && (
        <MarkdownToolbar
          open={mdToolbarOpen}
          onToggle={() => setMdToolbarOpen((value) => !value)}
          onAction={(action: MarkdownAction) => editorRef.current?.applyAction(action)}
          onAttach={() => fileInputRef.current?.click()}
        />
      )}

      {recoveredDraft && (
        <div className="banner draft">
          <AlertIcon />
          <span className="grow">
            Найдена несохранённая версия от {formatDraftTime(recoveredDraft.savedAt)}. Восстановить
            её?
          </span>
          <button className="btn" onClick={onDiscardDraft}>
            Удалить
          </button>
          <button className="btn primary" onClick={onRestoreDraft}>
            Восстановить
          </button>
        </div>
      )}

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

      {attachError && (
        <div className="banner error">
          <AlertIcon />
          <span className="grow">{attachError}</span>
          <button className="icon-btn" onClick={() => setAttachError(null)} aria-label="Скрыть">
            <XIcon />
          </button>
        </div>
      )}

      <div className="note-scroll">
        <div
          className={dragActive ? 'note-wrap drop-active' : 'note-wrap'}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {dragActive && <div className="attach-overlay">Отпустите файл, чтобы прикрепить</div>}
          {uploading && <div className="attach-overlay">Загружаю вложение…</div>}
          <div className="note-meta">
            <span>Обновлено {formatDateTime(note.updatedAt)}</span>
            <span className="dot">·</span>
            <span>{words} слов</span>
          </div>

          {mode === 'reading' && resumePosition && (
            <div className="resume-reading">
              <button className="resume-reading-main" onClick={continueReading}>
                Продолжить чтение
                {resumePosition.heading && <span> · {resumePosition.heading}</span>}
              </button>
              <button
                className="resume-reading-close"
                onClick={dismissResume}
                aria-label="Скрыть предложение продолжить чтение"
                title="Больше не предлагать для этой заметки"
              >
                ×
              </button>
            </div>
          )}

          {mode === 'reading' ? (
            <article
              ref={articleRef}
              className="markdown"
              onClick={handleContentClick}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          ) : (
            <Suspense fallback={<div className="editor-loading">Загружаю редактор…</div>}>
              <MarkdownEditor
                ref={editorRef}
                docKey={note.path}
                value={draft}
                mode={mode}
                wikiTargets={wikiTargets}
                headingTitle={note.title}
                spellcheck={spellcheck}
                wikiAutocomplete={wikiAutocomplete}
                onAttachFile={uploadAttachment}
                jumpLine={jumpLine == null ? null : jumpLine + frontmatterOffset}
                onJumpHandled={onJumpHandled}
                onChange={onDraft}
              />
            </Suspense>
          )}

          <div className="editor-hint">
            {mode === 'reading'
              ? 'Переключитесь в Live или Source, чтобы править Markdown'
              : mode === 'live'
                ? 'Ctrl+S — сохранить · вставьте изображение из буфера · выделите текст для форматирования'
                : 'Ctrl+S — сохранить · Ctrl+V — вставить изображение · Esc — закрыть панели'}
          </div>

          {mode === 'reading' && (previousPage || nextPage) && (
            <nav className="wiki-page-nav" aria-label="Соседние страницы">
              {previousPage ? (
                <button onClick={() => onOpenNote(previousPage.path)}>
                  <span>← Предыдущая</span>
                  <strong>{previousPage.title}</strong>
                </button>
              ) : (
                <span />
              )}
              {nextPage ? (
                <button className="next" onClick={() => onOpenNote(nextPage.path)}>
                  <span>Следующая →</span>
                  <strong>{nextPage.title}</strong>
                </button>
              ) : (
                <span />
              )}
            </nav>
          )}
        </div>
      </div>

      {lightbox && (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Просмотр изображения"
          onClick={() => setLightbox(null)}
        >
          <button
            className="lightbox-close"
            onClick={() => setLightbox(null)}
            aria-label="Закрыть изображение"
          >
            ×
          </button>
          <img
            src={lightbox.src}
            alt={lightbox.alt}
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
