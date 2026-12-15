import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { api, describeError, type PublicSiteStatus } from '../api';
import type { Note, NoteLinks } from '../types';
import { BookIcon, ExternalIcon, GearIcon, LinkIcon, XIcon } from '../icons';
import { isPublished, publicNoteUrl } from '../publication';

export type ContextPanelProps = {
  vaultId: string;
  notePath: string | null;
  note: Note | null;
  content: string;
  mode: 'reading' | 'live' | 'source';
  onOpenNote: (path: string, line?: number) => void;
  onClose: () => void;
  onResizeStart: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onResizeReset: () => void;
  siteStatus?: PublicSiteStatus | null;
  onOpenSiteSettings?: () => void;
  onPublishNote?: (path: string, published: boolean) => Promise<unknown>;
};

type Heading = { level: number; text: string; index: number };

function stripInline(value: string): string {
  return value
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1');
}

function parseHeadings(content: string): Heading[] {
  const lines = content.split('\n');
  const headings: Heading[] = [];
  let inCode = false;
  let inFrontmatter = false;
  let frontmatterDone = false;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];

    if (index === 0 && line.trim() === '---') {
      inFrontmatter = true;
      continue;
    }
    if (inFrontmatter) {
      if (line.trim() === '---') {
        inFrontmatter = false;
        frontmatterDone = true;
      }
      continue;
    }
    if (!frontmatterDone && index === 0) frontmatterDone = true;

    if (/^\s*(```|~~~)/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;

    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    headings.push({
      level: match[1].length,
      text: stripInline(match[2]).trim(),
      index: headings.length,
    });
  }

  return headings;
}

export function ContextPanel({
  vaultId,
  notePath,
  note,
  content,
  mode,
  onOpenNote,
  onClose,
  onResizeStart,
  onResizeReset,
  siteStatus,
  onOpenSiteSettings,
  onPublishNote,
}: ContextPanelProps) {
  const [tab, setTab] = useState<'links' | 'outline' | 'site'>('outline');
  const [publishing, setPublishing] = useState(false);
  const [siteError, setSiteError] = useState<string | null>(null);
  const [activeHeading, setActiveHeading] = useState(0);
  const [links, setLinks] = useState<NoteLinks | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollLockRef = useRef(0);

  useEffect(() => {
    if (!notePath) {
      setLinks(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    api
      .noteLinks(vaultId, notePath)
      .then((response) => {
        if (!cancelled) setLinks(response);
      })
      .catch((err) => {
        if (!cancelled) setError(describeError(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [vaultId, notePath]);

  const headings = useMemo(() => {
    const all = parseHeadings(content);
    const title = (note?.title ?? '').trim().toLowerCase();
    if (all[0]?.level === 1 && all[0].text.trim().toLowerCase() === title) {
      return all.slice(1).map((heading, index) => ({ ...heading, index }));
    }
    return all;
  }, [content, note?.title]);
  const backlinks = links?.backlinks ?? [];
  const mentions = links?.mentions ?? [];
  const site = siteStatus?.site ?? null;
  const notePublished = isPublished(note?.frontmatter);
  const noteUrl = note ? publicNoteUrl(site, note.path) : null;
  const publishedCount = siteStatus?.stats.published ?? 0;
  const totalCount = siteStatus?.stats.total ?? 0;
  const sitePercent = totalCount > 0 ? Math.round((publishedCount / totalCount) * 100) : 0;

  async function toggleNotePublication() {
    if (!note || !onPublishNote || publishing) return;
    setPublishing(true);
    setSiteError(null);
    try {
      await onPublishNote(note.path, !notePublished);
    } catch (err) {
      setSiteError(describeError(err));
    } finally {
      setPublishing(false);
    }
  }

  useLayoutEffect(() => {
    scrollLockRef.current = 0;
    setActiveHeading(0);
  }, [notePath]);

  useLayoutEffect(() => {
    if (tab !== 'outline' || mode !== 'reading' || headings.length === 0) return;

    const container = document.querySelector('.note-scroll');
    if (!(container instanceof HTMLElement)) return;

    const updateActive = () => {
      // Clicking an outline item starts a smooth scroll. During that animation
      // do not let intermediate sections steal the active state.
      if (Date.now() < scrollLockRef.current) return;
      if (container.scrollTop + container.clientHeight >= container.scrollHeight - 4) {
        setActiveHeading(Math.max(0, headings.length - 1));
        return;
      }

      const nodes = Array.from(container.querySelectorAll('h1, h2, h3, h4, h5, h6'));
      const title = (note?.title ?? '').trim().toLowerCase();
      if (
        nodes[0] instanceof HTMLElement &&
        nodes[0].tagName === 'H1' &&
        (nodes[0].textContent ?? '').trim().toLowerCase() === title
      ) {
        nodes.shift();
      }
      const threshold = container.getBoundingClientRect().top + 90;
      let active = 0;
      nodes.forEach((node, index) => {
        if (node.getBoundingClientRect().top <= threshold) active = index;
      });
      setActiveHeading(Math.min(active, headings.length - 1));
    };

    updateActive();
    container.addEventListener('scroll', updateActive, { passive: true });
    return () => container.removeEventListener('scroll', updateActive);
  }, [tab, mode, headings.length, notePath, note?.title]);

  function jumpToHeading(index: number) {
    scrollLockRef.current = Date.now() + 700;
    setActiveHeading(index);
    window.dispatchEvent(new CustomEvent('vault:outline-jump', { detail: { index } }));
  }

  return (
    <aside className="context-panel" aria-label="Контекст заметки">
      <div
        className="resize-handle panel-resize"
        onPointerDown={onResizeStart}
        onDoubleClick={onResizeReset}
        title="Потяните, чтобы изменить ширину. Двойной клик — сброс"
      />
      <div className="context-head">
        <span>Контекст</span>
        <button className="icon-btn" onClick={onClose} title="Скрыть панель" aria-label="Скрыть панель">
          <XIcon />
        </button>
      </div>

      <div className="context-tabs" role="tablist">
        <button
          className={tab === 'outline' ? 'active' : ''}
          onClick={() => setTab('outline')}
          role="tab"
          aria-selected={tab === 'outline'}
        >
          <BookIcon /> Структура
          {headings.length > 0 && <span className="context-count">{headings.length}</span>}
        </button>
        <button
          className={tab === 'links' ? 'active' : ''}
          onClick={() => setTab('links')}
          role="tab"
          aria-selected={tab === 'links'}
        >
          <LinkIcon /> Связи
          {backlinks.length + mentions.length > 0 && (
            <span className="context-count">{backlinks.length + mentions.length}</span>
          )}
        </button>
        <button
          className={tab === 'site' ? 'active' : ''}
          onClick={() => setTab('site')}
          role="tab"
          aria-selected={tab === 'site'}
        >
          <ExternalIcon /> Сайт
          {site?.enabled && <span className="context-dot on" />}
        </button>
      </div>

      <div className="context-body">
        {tab === 'site' ? (
          <div className="context-site">
            {!site ? (
              <div className="context-empty">
                Сайт ещё не открыт.
                {onOpenSiteSettings && (
                  <button className="btn block context-site-open" onClick={onOpenSiteSettings}>
                    Настроить сайт
                  </button>
                )}
              </div>
            ) : (
              <>
                <section className="site-card-mini">
                  <div className="site-card-title">
                    <span className={site.enabled ? 'context-dot on' : 'context-dot'} />
                    {site.title}
                  </div>
                  <div className="site-card-state">
                    {site.enabled ? 'Сайт открыт' : 'Сайт закрыт для читателей'}
                  </div>
                  <code className="site-card-url">{site.urlPath}</code>
                  <div className="site-card-stats">
                    <span>Опубликовано</span>
                    <span>
                      {publishedCount} из {totalCount} заметок
                    </span>
                  </div>
                  <div className="site-bar" aria-hidden="true">
                    <span style={{ width: `${sitePercent}%` }} />
                  </div>
                  {site.enabled && (
                    <a className="site-open-link" href={site.urlPath} target="_blank" rel="noreferrer">
                      Открыть сайт <ExternalIcon />
                    </a>
                  )}
                </section>

                {note && (
                  <section className="context-section site-note">
                    <h4>Эта заметка</h4>
                    <div className="site-note-state">
                      <span className={notePublished ? 'context-dot on' : 'context-dot'} />
                      {notePublished ? 'Опубликовано' : 'Закрыта'}
                    </div>
                    {notePublished && noteUrl && (
                      <code className="site-note-url">{noteUrl}</code>
                    )}
                    {onPublishNote && (
                      <button
                        className={notePublished ? 'btn block' : 'btn primary block'}
                        disabled={publishing}
                        onClick={() => void toggleNotePublication()}
                      >
                        {publishing
                          ? 'Сохраняю…'
                          : notePublished
                            ? 'Снять с публикации'
                            : 'Опубликовать'}
                      </button>
                    )}
                    {siteError && <div className="context-empty small">{siteError}</div>}
                  </section>
                )}

                {onOpenSiteSettings && (
                  <button className="btn subtle block site-settings-btn" onClick={onOpenSiteSettings}>
                    <GearIcon /> Настройки сайта
                  </button>
                )}
              </>
            )}
          </div>
        ) : tab === 'links' ? (
          <>
            {!notePath && <div className="context-empty">Откройте заметку</div>}
            {error && <div className="context-empty">{error}</div>}
            {loading && !links && <div className="context-empty">Ищу связи…</div>}

            {notePath && (
              <>
                <section className="context-section">
                  <h4>
                    Обратные ссылки <span>{backlinks.length}</span>
                  </h4>
                  {backlinks.length === 0 && !loading ? (
                    <p className="context-empty small">Пока никто не ссылается на эту заметку</p>
                  ) : (
                    backlinks.map((item) => (
                      <button
                        key={item.path}
                        className="context-item"
                        onClick={() => onOpenNote(item.path, item.line)}
                        title={item.path}
                      >
                        <span className="context-item-title">{item.title}</span>
                        <span className="context-item-path">{item.path}</span>
                        <span className="context-item-snippet">{item.snippet}</span>
                      </button>
                    ))
                  )}
                </section>

                <section className="context-section">
                  <h4>
                    Упоминания без ссылки <span>{mentions.length}</span>
                  </h4>
                  {mentions.length === 0 && !loading ? (
                    <p className="context-empty small">Упоминаний без ссылки нет</p>
                  ) : (
                    mentions.map((item) => (
                      <button
                        key={item.path}
                        className="context-item"
                        onClick={() => onOpenNote(item.path, item.line)}
                        title={item.path}
                      >
                        <span className="context-item-title">{item.title}</span>
                        <span className="context-item-path">{item.path}</span>
                        <span className="context-item-snippet">{item.snippet}</span>
                      </button>
                    ))
                  )}
                </section>
              </>
            )}
          </>
        ) : (
          <>
            {headings.length === 0 ? (
              <div className="context-empty">В заметке нет заголовков</div>
            ) : (
              <div className="outline-list">
                {headings.map((heading) => (
                  <button
                    key={`${heading.index}-${heading.text}`}
                    className={
                      heading.index === activeHeading ? 'outline-item active' : 'outline-item'
                    }
                    style={{ paddingLeft: 10 + (heading.level - 1) * 12 }}
                    onClick={() => jumpToHeading(heading.index)}
                    title={heading.text}
                  >
                    {heading.text}
                  </button>
                ))}
              </div>
            )}
            {note && (
              <div className="context-footnote">
                {note.path} · {headings.length} заголовков
              </div>
            )}
          </>
        )}
      </div>


    </aside>
  );
}
