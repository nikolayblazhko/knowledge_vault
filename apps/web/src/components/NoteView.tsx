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
import { describeError, type PublicSiteStatus } from '../api';
import { renderMarkdown, stripFrontmatter } from '../markdown';
import type { Note } from '../types';
import {
  AlertIcon,
  BookIcon,
  ColumnsIcon,
  HistoryIcon,
  LinkIcon,
  MoreIcon,
  ExternalIcon,
  PanelIcon,
  PaperclipIcon,
  PencilIcon,
  StarIcon,
  XIcon,
} from '../icons';
import { formatDateTime } from '../utils';
import { MODE_LABELS, TERMS } from '../i18n';
import { formatDraftTime, type StoredDraft } from '../drafts';
import { isPublished, publicNoteUrl } from '../publication';
import type { MarkdownEditorHandle } from '../editor/MarkdownEditor';
import type { MarkdownAction } from '../editor/formatActions';
import { MarkdownToolbar } from './MarkdownToolbar';
import { SaveStatus } from './SaveStatus';
const MarkdownEditor = lazy(() =>
  import('../editor/MarkdownEditor').then((module) => ({ default: module.MarkdownEditor })),
);

export type ViewMode = 'reading' | 'live' | 'source';

type PageLink = { path: string; title: string };

export type NoteViewProps = {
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
  onSave: (force?: boolean) => Promise<boolean> | void;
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
  onCopyToOrganization?: () => void;
  onCopyLink?: () => void;
  saveError?: string | null;
  onRetrySave?: () => void;
  onClose?: () => void;
  previousPage?: PageLink | null;
  nextPage?: PageLink | null;
  favorite?: boolean;
  onToggleFavorite?: () => void;
  siteStatus?: PublicSiteStatus | null;
  onPublishNote?: (path: string, published: boolean) => Promise<unknown>;
  onOpenSiteSettings?: () => void;
  resolveWikiPath?: (target: string) => string | null;
  notePathExists?: (path: string) => boolean;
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
  onCopyToOrganization,
  onCopyLink,
  saveError,
  onRetrySave,
  onClose,
  previousPage,
  nextPage,
  favorite,
  onToggleFavorite,
  siteStatus,
  onPublishNote,
  onOpenSiteSettings,
  resolveWikiPath,
  notePathExists,
}: NoteViewProps) {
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

  const [publishOpen, setPublishOpen] = useState(false);
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const publishRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!publishOpen) return;
    const close = (event: globalThis.MouseEvent) => {
      if (!publishRef.current?.contains(event.target as Node)) setPublishOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [publishOpen]);

  useEffect(() => {
    if (!publishOpen) return;
    setPublishError(null);
  }, [publishOpen, note?.path]);

  const published = isPublished(note?.frontmatter);
  const site = siteStatus?.site ?? null;
  const noteUrl = note && published ? publicNoteUrl(site, note.path) : null;

  const unpublishedLinks = useMemo(() => {
    if (!publishOpen || !note || !siteStatus) return [];
    const source = stripFrontmatter(dirty && draft ? draft : note.content);
    const parsed = new DOMParser().parseFromString(
      renderMarkdown(source, note.path, vaultId),
      'text/html',
    );
    const known = new Set(siteStatus.publishedPaths);
    const seen = new Set<string>();
    const found: Array<{ path: string; title: string }> = [];

    for (const anchor of Array.from(parsed.querySelectorAll('a'))) {
      let target = anchor.getAttribute('data-note');
      if (!target) {
        const wiki = anchor.getAttribute('data-wiki');
        target = wiki ? (resolveWikiPath?.(wiki) ?? null) : null;
      }
      if (!target || target === note.path || seen.has(target)) continue;
      if (!/\.md$/i.test(target) || known.has(target)) continue;
      if (notePathExists && !notePathExists(target)) continue;
      seen.add(target);
      found.push({
        path: target,
        title: (anchor.textContent ?? '').trim() || target.replace(/\.md$/i, ''),
      });
      if (found.length >= 3) break;
    }

    return found;
  }, [publishOpen, note, siteStatus, dirty, draft, vaultId, resolveWikiPath, notePathExists]);

  async function togglePublished(next: boolean) {
    if (!note || !onPublishNote || publishBusy) return;
    setPublishBusy(true);
    setPublishError(null);
    try {
      if (dirty) {
        const saved = await Promise.resolve(onSave(true));
        if (saved === false) return;
      }
      await onPublishNote(note.path, next);
    } catch (err) {
      setPublishError(describeError(err));
    } finally {
      setPublishBusy(false);
    }
  }

  async function publishLinked(path: string) {
    if (!onPublishNote || publishBusy) return;
    setPublishBusy(true);
    setPublishError(null);
    try {
      await onPublishNote(path, true);
    } catch (err) {
      setPublishError(describeError(err));
    } finally {
      setPublishBusy(false);
    }
  }

  function copyNoteUrl() {
    if (!noteUrl) return;
    void navigator.clipboard.writeText(noteUrl).then(
      () => {
        setLinkCopied(true);
        window.setTimeout(() => setLinkCopied(false), 1600);
      },
      () => setPublishError('Не удалось скопировать ссылку'),
    );
  }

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
    if (mode !== 'reading') return;
    const article = articleRef.current;
    if (!article) return;
    const items = Array.from(article.querySelectorAll('ul > li, ol > li'));
    const linked = items.filter((item) =>
      item.querySelector('a[data-wiki], a[data-note], a[href]:not([href="#"])'),
    );
    const prose = Array.from(article.querySelectorAll('p')).filter(
      (paragraph) => (paragraph.textContent ?? '').trim().length > 80,
    );
    const isLinkIndex =
      items.length >= 6 &&
      linked.length / items.length >= 0.65 &&
      prose.length <= 2;
    article.classList.toggle('link-index', isLinkIndex);
  }, [html, mode]);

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
        <h2>{hasNotes ? 'Выберите заметку' : `В ${TERMS.repositoryPlural} пока нет заметок`}</h2>
        <p>
          {hasNotes
            ? 'Откройте файл в дереве слева или найдите заметку через поиск.'
            : `Создайте первую заметку — она сразу станет коммитом в вашем ${TERMS.repositoryPlural}.`}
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
    <div className="note-view">
      <div className="note-toolbar note-header">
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
            <span className="save-status ok">Сохранено</span>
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
          {onTogglePanel && (
            <button
              className={panelOpen ? 'icon-btn context-toggle active' : 'icon-btn context-toggle'}
              onClick={onTogglePanel}
              title={panelOpen ? 'Скрыть контекст' : 'Показать контекст'}
              aria-label={panelOpen ? 'Скрыть контекст' : 'Показать контекст'}
              aria-pressed={panelOpen}
            >
              <PanelIcon />
            </button>
          )}
          {onPublishNote && note && (
            <div className="note-publish" ref={publishRef}>
              <button
                className={`pub-btn${publishOpen ? ' active' : ''}${published ? ' on' : ''}`}
                onClick={() => setPublishOpen((value) => !value)}
                title={published ? 'Заметка опубликована на сайте' : 'Опубликовать заметку на сайте'}
                aria-expanded={publishOpen}
                aria-haspopup="dialog"
              >
                <span className={published ? 'pub-dot on' : 'pub-dot'} />
                {published ? 'Опубликовано' : 'Опубликовать'}
              </button>
              {publishOpen && (
                <div className="pub-pop" role="dialog" aria-label="Публикация заметки">
                  <h4>Публикация заметки</h4>
                  <p className="pub-sub">
                    Пишет <code>publish: true</code> в шапку заметки — отметка хранится в git.
                  </p>
                  <div className="pub-row">
                    <span>Опубликовать</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={published}
                      className={published ? 'pub-switch on' : 'pub-switch'}
                      disabled={publishBusy}
                      onClick={() => void togglePublished(!published)}
                      title={published ? 'Снять заметку с публикации' : 'Опубликовать заметку'}
                    >
                      <span />
                    </button>
                  </div>
                  {publishError && <div className="pub-error">{publishError}</div>}
                  {published && noteUrl && (
                    <div className="pub-link">
                      <span>Ссылка</span>
                      <code>{noteUrl}</code>
                      <button type="button" className="pub-copy" onClick={copyNoteUrl}>
                        {linkCopied ? 'Скопировано' : 'Копировать'}
                      </button>
                    </div>
                  )}
                  {published && !site && (
                    <div className="pub-hint">
                      Сайт ещё не открыт — ссылка появится после запуска сайта.{' '}
                      {onOpenSiteSettings && (
                        <button type="button" className="pub-text-btn" onClick={onOpenSiteSettings}>
                          Настроить сайт
                        </button>
                      )}
                    </div>
                  )}
                  {!published && (
                    <div className="pub-hint">
                      Заметка станет доступна читателям сразу после публикации.
                    </div>
                  )}
                  {unpublishedLinks.length > 0 && (
                    <div className="pub-warn">
                      Ссылка на «{unpublishedLinks[0].title}» не опубликована — на сайте она будет
                      обычным текстом.{' '}
                      <button
                        type="button"
                        className="pub-text-btn"
                        disabled={publishBusy}
                        onClick={() => void publishLinked(unpublishedLinks[0].path)}
                      >
                        Опубликовать тоже
                      </button>
                    </div>
                  )}
                  {onOpenSiteSettings && (
                    <button type="button" className="pub-settings" onClick={onOpenSiteSettings}>
                      <ExternalIcon /> Настройки сайта
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="mode-switch" role="group" aria-label="Режим редактора">
            <button
              className={mode === 'reading' ? 'active' : ''}
              aria-pressed={mode === 'reading'}
              onClick={() => onMode('reading')}
            >
              {MODE_LABELS.reading}
            </button>
            <button
              className={mode === 'live' ? 'active' : ''}
              aria-pressed={mode === 'live'}
              onClick={() => onMode('live')}
              title="Живой предпросмотр: разметка скрыта вне активной строки"
            >
              {MODE_LABELS.live}
            </button>
            <button
              className={mode === 'source' ? 'active' : ''}
              aria-pressed={mode === 'source'}
              onClick={() => onMode('source')}
            >
              {MODE_LABELS.source}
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
                {onCopyToOrganization && (
                  <button
                    onClick={() => {
                      setMoreOpen(false);
                      onCopyToOrganization();
                    }}
                  >
                    <BookIcon /> Скопировать в {TERMS.organizationAccusative}
                  </button>
                )}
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
                {onCopyLink && (
                  <button
                    onClick={() => {
                      setMoreOpen(false);
                      onCopyLink();
                    }}
                  >
                    <LinkIcon /> Скопировать ссылку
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

          {dirty && (
            <button
              className="btn primary save-dirty"
              onClick={() => onSave()}
              disabled={saving}
              title="Сохранить и закоммитить (Ctrl+S)"
            >
              {saving ? 'Сохраняется…' : 'Сохранить'}
              <kbd>Ctrl+S</kbd>
            </button>
          )}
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
            <div className="note-meta-actions">
              {onToggleFavorite && (
                <button
                  className={favorite ? 'meta-action active' : 'meta-action'}
                  onClick={onToggleFavorite}
                  title={favorite ? 'Убрать из избранного' : 'Добавить в избранное'}
                  aria-pressed={favorite}
                >
                  <StarIcon />
                  {favorite ? 'В избранном' : 'В избранное'}
                </button>
              )}
            </div>
            <SaveStatus
              savedAt={savedAt}
              saving={saving}
              dirty={dirty}
              error={saveError ?? null}
              onRetry={onRetrySave}
            />
            <span>Обновлено {formatDateTime(note.updatedAt)}</span>
            <span className="dot">·</span>
            <span>{words} слов</span>
          </div>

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
              ? `Переключитесь в ${MODE_LABELS.live} или «${MODE_LABELS.source}», чтобы править Markdown`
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
