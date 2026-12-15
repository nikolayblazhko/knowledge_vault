import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent, ReactNode } from 'react';
import {
  api,
  ApiError,
  describeError,
  type PublicBaseMeta,
  type PublicContents,
  type PublicNote,
  type PublicNotePage,
  type PublicNoteRef,
  type PublicSection,
  type PublicSearchHit,
} from '../api';
import { IconSpinner } from '../icons';
import { renderMarkdown } from '../markdown';
import { encodePath, type Route } from '../router';
import { pluralNotes } from '../utils';

type Props = {
  slug: string;
  notePath: string | null;
  navigate: (route: Route, options?: { replace?: boolean }) => void;
};

type State =
  | { kind: 'loading' }
  | { kind: 'contents'; data: PublicContents }
  | { kind: 'note'; data: PublicNotePage }
  | { kind: 'error'; status: number; message: string };

type TocItem = { id: string; text: string; level: 2 | 3 };
type OpenFn = (route: Route) => (event: MouseEvent<HTMLAnchorElement>) => void;
type Theme = 'dark' | 'light';

type NavNote = { kind: 'note'; note: PublicNoteRef };
type NavFolder = { kind: 'folder'; title: string; children: NavNode[] };
type NavNode = NavNote | NavFolder;

type RenderedNote = {
  html: string;
  toc: TocItem[];
  minutes: number;
};

const MONTHS = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
];

function formatDate(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

function formatCount(count: number): string {
  return `${count} ${pluralNotes(count)}`;
}

const FOLDER_LABELS: Record<string, string> = {
  architecture: 'Архитектура',
  decisions: 'Решения',
  design: 'Дизайн',
  docs: 'Документация',
  engineering: 'Разработка',
  guides: 'Руководства',
  incidents: 'Инциденты',
  meetings: 'Встречи',
  notes: 'Заметки',
  onboarding: 'Онбординг',
  policies: 'Политики',
  processes: 'Процессы',
  product: 'Продукт',
  projects: 'Проекты',
  research: 'Исследования',
  support: 'Поддержка',
  team: 'Команда',
};

function humanizeFolder(name: string): string {
  const known = FOLDER_LABELS[name.toLowerCase()];
  if (known) return known;
  const words = name.replace(/[-_]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : name;
}

function buildNodes(items: { note: PublicNoteRef; parts: string[] }[]): NavNode[] {
  type Entry = { type: 'note'; note: PublicNoteRef } | { type: 'folder'; name: string };
  const order: Entry[] = [];
  const folders = new Map<string, { note: PublicNoteRef; parts: string[] }[]>();

  for (const item of items) {
    if (item.parts.length <= 1) {
      order.push({ type: 'note', note: item.note });
      continue;
    }
    const name = item.parts[0] ?? '';
    if (!folders.has(name)) {
      folders.set(name, []);
      order.push({ type: 'folder', name });
    }
    folders.get(name)?.push({ note: item.note, parts: item.parts.slice(1) });
  }

  return order.map((entry) =>
    entry.type === 'note'
      ? { kind: 'note', note: entry.note }
      : {
          kind: 'folder',
          title: humanizeFolder(entry.name),
          children: buildNodes(folders.get(entry.name) ?? []),
        },
  );
}

function sectionNodes(section: PublicSection): NavNode[] {
  const prefix = section.id === 'root' ? '' : `${section.id.slice(4)}/`;
  const items = section.notes.map((note) => {
    const relative = prefix && note.path.startsWith(prefix) ? note.path.slice(prefix.length) : note.path;
    return { note, parts: relative.split('/').filter(Boolean) };
  });
  return buildNodes(items);
}

function initialTheme(): Theme {
  try {
    const saved = window.localStorage.getItem('vault.public.theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // storage can be unavailable in privacy modes
  }
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function MenuGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function SearchGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="1.7" />
      <path d="m16 16 4.5 4.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function ThemeGlyph({ theme }: { theme: Theme }) {
  if (theme === 'dark') {
    return (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.7" />
        <path
          d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6 6.2 6.2M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M20.2 15.2A8.5 8.5 0 0 1 8.8 3.8a8.5 8.5 0 1 0 11.4 11.4Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HomeGlyph() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="m4 10 8-6.5 8 6.5v9.5H4V10Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M9.5 20v-5.5h5V20" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

/** Visitor-facing docs site: published-only tree, pages and search. */
export function PublicBaseView({ slug, notePath, navigate }: Props) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    const load = notePath
      ? api.publicNote(slug, notePath).then((data) => ({ kind: 'note' as const, data }))
      : api.publicContents(slug).then((data) => ({ kind: 'contents' as const, data }));
    load
      .then((next) => {
        if (alive) setState(next);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        const status = error instanceof ApiError ? error.status : 0;
        setState({ kind: 'error', status, message: describeError(error) });
      });
    return () => {
      alive = false;
    };
  }, [slug, notePath]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
    setSearchOpen(false);
  }, [slug, notePath]);

  useEffect(() => {
    const previous = document.documentElement.dataset.theme;
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('vault.public.theme', theme);
    } catch {
      // ignore storage failures
    }
    return () => {
      if (previous) document.documentElement.dataset.theme = previous;
      else delete document.documentElement.dataset.theme;
    };
  }, [theme]);

  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  const base = state.kind === 'contents' || state.kind === 'note' ? state.data.base : null;

  useEffect(() => {
    if (!base) return;
    document.title =
      state.kind === 'note' ? `${state.data.note.title} — ${base.title}` : base.title;
    return () => {
      document.title = 'Vault';
    };
  }, [base, state]);

  useEffect(() => {
    if (!base) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [base]);

  const open: OpenFn = (route) => (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    navigate(route);
  };

  if (state.kind === 'loading') {
    return (
      <div className="site">
        <div className="site-top site-top-plain">
          <span className="site-brand">
            <span className="site-mark">V</span>
            <span className="site-brand-name">Публичная база знаний</span>
          </span>
        </div>
        <div className="site-loading">
          <IconSpinner className="spin" /> Загружаю базу…
        </div>
      </div>
    );
  }

  if (state.kind === 'error') {
    const missing = state.status === 404;
    return (
      <div className="site">
        <div className="site-top site-top-plain">
          <a className="site-brand" href="/" onClick={open({ kind: 'home' })}>
            <span className="site-mark">V</span>
            <span className="site-brand-name">Vault</span>
          </a>
        </div>
        <div className="site-error">
          <div className="site-kicker">Публичная база знаний</div>
          <h1>{missing ? 'Страница не найдена' : 'Не удалось открыть сайт'}</h1>
          <p>
            {missing
              ? 'Такой страницы нет на опубликованном сайте или она ещё не опубликована.'
              : state.message}
          </p>
          <a className="site-error-link" href="/" onClick={open({ kind: 'home' })}>
            Перейти в Vault
          </a>
        </div>
      </div>
    );
  }

  const pageProps = {
    base: state.data.base,
    sections: state.data.sections,
    open,
    onSearch: () => setSearchOpen(true),
    theme,
    onToggleTheme: () => setTheme((current) => (current === 'dark' ? 'light' : 'dark')),
  };

  return (
    <>
      {state.kind === 'contents' ? (
        <HomePage {...pageProps} data={state.data} />
      ) : (
        <NotePage {...pageProps} data={state.data} />
      )}
      {searchOpen && base && (
        <SearchPalette base={base} navigate={navigate} onClose={() => setSearchOpen(false)} />
      )}
    </>
  );
}

type ShellProps = {
  base: PublicBaseMeta;
  sections: PublicSection[];
  open: OpenFn;
  onSearch: () => void;
  theme: Theme;
  onToggleTheme: () => void;
};

function SiteTop({
  base,
  open,
  onSearch,
  theme,
  onToggleTheme,
  onMenu,
}: {
  base: PublicBaseMeta;
  open: OpenFn;
  onSearch: () => void;
  theme: Theme;
  onToggleTheme: () => void;
  onMenu?: () => void;
}) {
  return (
    <header className="site-top">
      {onMenu && (
        <button className="site-menu-btn" type="button" onClick={onMenu} aria-label="Открыть разделы">
          <MenuGlyph />
        </button>
      )}
      <a
        className="site-brand"
        href={`/pub/${encodeURIComponent(base.slug)}`}
        onClick={open({ kind: 'pub-contents', slug: base.slug })}
      >
        <span className="site-mark">V</span>
        <span className="site-brand-name">{base.title}</span>
      </a>
      <button className="site-search" type="button" onClick={onSearch}>
        <SearchGlyph />
        <span className="site-search-label">Поиск по базе…</span>
        <kbd>Ctrl K</kbd>
      </button>
      <button
        className="site-icon-btn"
        type="button"
        onClick={onToggleTheme}
        aria-label={theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
        title={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
      >
        <ThemeGlyph theme={theme} />
      </button>
    </header>
  );
}

function SiteNav({
  base,
  sections,
  current,
  open,
  onNote,
}: {
  base: PublicBaseMeta;
  sections: PublicSection[];
  current: string | null;
  open: OpenFn;
  onNote?: () => void;
}) {
  const renderNodes = (nodes: NavNode[], depth: number) =>
    nodes.map((node) => {
      if (node.kind === 'note') {
        return (
          <a
            key={node.note.id}
            className={`site-link${node.note.path === current ? ' on' : ''}`}
            style={{ paddingLeft: `${10 + depth * 14}px` }}
            href={`/pub/${encodeURIComponent(base.slug)}/n/${encodePath(node.note.path)}`}
            onClick={(event) => {
              onNote?.();
              open({ kind: 'pub-note', slug: base.slug, path: node.note.path })(event);
            }}
          >
            {node.note.title}
          </a>
        );
      }
      return (
        <div className="site-folder" key={`${node.title}-${depth}`}>
          <div className="site-folder-title" style={{ paddingLeft: `${10 + depth * 14}px` }}>
            {node.title}
          </div>
          {renderNodes(node.children, depth + 1)}
        </div>
      );
    });

  return (
    <nav className="site-nav" aria-label="Разделы базы">
      <a
        className={`site-home-link${current === null ? ' on' : ''}`}
        href={`/pub/${encodeURIComponent(base.slug)}`}
        onClick={(event) => {
          onNote?.();
          open({ kind: 'pub-contents', slug: base.slug })(event);
        }}
      >
        <HomeGlyph />
        Главная
      </a>
      {sections.map((section) => {
        const nodes = sectionNodes(section);
        if (nodes.length === 0) return null;
        return (
          <div className="site-group" key={section.id}>
            <div className="site-group-title">{section.title}</div>
            {renderNodes(nodes, 0)}
          </div>
        );
      })}
    </nav>
  );
}

function SiteShell({
  base,
  sections,
  current,
  open,
  onSearch,
  theme,
  onToggleTheme,
  toc,
  children,
  pager,
}: ShellProps & {
  current: string | null;
  toc: TocItem[];
  children: ReactNode;
  pager?: React.ReactNode;
}) {
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    if (!drawer) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawer(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [drawer]);

  useEffect(() => {
    setDrawer(false);
  }, [current]);

  return (
    <div className="site">
      <SiteTop
        base={base}
        open={open}
        onSearch={onSearch}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onMenu={() => setDrawer(true)}
      />
      <div className="site-body">
        <aside className="site-side">
          <SiteNav base={base} sections={sections} current={current} open={open} />
        </aside>
        <main className="site-main">
          {children}
          {pager}
        </main>
        <aside className="site-toc">
          {toc.length > 0 && (
            <>
              <div className="site-toc-title">На этой странице</div>
              {toc.map((item) => (
                <a key={item.id} href={`#${item.id}`} className={`level-${item.level}`}>
                  {item.text}
                </a>
              ))}
            </>
          )}
        </aside>
      </div>
      <footer className="site-foot">
        <span>
          {base.vaultName} · {base.workspaceName}
        </span>
        <span>Собрано в Vault</span>
      </footer>
      {drawer && (
        <>
          <div className="site-scrim" onClick={() => setDrawer(false)} />
          <aside className="site-drawer" aria-label="Разделы базы">
            <div className="site-drawer-head">
              <span className="site-brand">
                <span className="site-mark">V</span>
                <span className="site-brand-name">{base.title}</span>
              </span>
              <button
                className="site-icon-btn"
                type="button"
                onClick={() => setDrawer(false)}
                aria-label="Закрыть меню"
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            <button className="site-search site-search-drawer" type="button" onClick={onSearch}>
              <SearchGlyph />
              <span className="site-search-label">Поиск по базе…</span>
            </button>
            <SiteNav
              base={base}
              sections={sections}
              current={current}
              open={open}
              onNote={() => setDrawer(false)}
            />
          </aside>
        </>
      )}
    </div>
  );
}

function resolvePublicPath(
  raw: string,
  pathSet: Set<string>,
): string | null {
  const clean = raw.replace(/^\/+/, '');
  const basePath = clean.split('#')[0] ?? '';
  const candidates = [basePath, `${basePath}.md`, `${basePath.replace(/\.md$/i, '')}/index.md`];
  const hit = candidates.find((candidate) => pathSet.has(candidate));
  if (hit) return hit;
  const lower = new Map<string, string>();
  for (const path of pathSet) lower.set(path.toLowerCase(), path);
  for (const candidate of candidates) {
    const found = lower.get(candidate.toLowerCase());
    if (found) return found;
  }
  return null;
}

function prepareRendered(
  markdown: string,
  notePath: string,
  base: PublicBaseMeta,
  sections: PublicSection[],
  homeAvailable: boolean,
): RenderedNote {
  const pathSet = new Set<string>();
  for (const section of sections) {
    for (const note of section.notes) pathSet.add(note.path);
  }
  if (homeAvailable) pathSet.add(base.homePath);

  const html = renderMarkdown(markdown, notePath, '', {
    assetUrl: (path) => api.publicRawUrl(base.slug, path),
    noteUrl: (path) => {
      const target = resolvePublicPath(path, pathSet);
      if (!target) return null;
      if (target === base.homePath) return `/pub/${encodeURIComponent(base.slug)}`;
      return `/pub/${encodeURIComponent(base.slug)}/n/${encodePath(target)}`;
    },
  });

  const dom = new DOMParser().parseFromString(`<div id="pub-root">${html}</div>`, 'text/html');
  const root = dom.getElementById('pub-root');
  if (!root) return { html, toc: [], minutes: 1 };

  for (const anchor of Array.from(root.querySelectorAll('a.missing'))) {
    anchor.replaceWith(dom.createTextNode(anchor.textContent ?? ''));
  }

  const first = root.firstElementChild;
  if (first?.tagName === 'H1') first.remove();

  const toc: TocItem[] = [];
  for (const heading of Array.from(root.querySelectorAll('h2, h3'))) {
    const text = heading.textContent?.trim() ?? '';
    if (!text) continue;
    const id = `site-h-${toc.length + 1}`;
    heading.id = id;
    toc.push({ id, text, level: heading.tagName === 'H2' ? 2 : 3 });
  }

  const words = (root.textContent ?? '').trim().split(/\s+/).filter(Boolean).length;
  return { html: root.innerHTML, toc, minutes: Math.max(1, Math.ceil(words / 180)) };
}

function NoteMeta({ updatedAt, minutes, count }: { updatedAt: string; minutes?: number; count?: string }) {
  const chunks: string[] = [];
  const date = formatDate(updatedAt);
  if (date) chunks.push(`Обновлено ${date}`);
  if (minutes) chunks.push(`${minutes} мин чтения`);
  if (count) chunks.push(count);
  return (
    <div className="site-meta">
      {chunks.map((chunk, index) => (
        <span key={chunk}>
          {index > 0 && (
            <span className="site-meta-dot" aria-hidden="true">
              ·
            </span>
          )}
          {chunk}
        </span>
      ))}
    </div>
  );
}

function HomePage({ base, sections, open, data, ...shell }: ShellProps & { data: PublicContents }) {
  const home = data.home;
  const homeAvailable = home !== null;
  const rendered = useMemo(
    () =>
      home
        ? prepareRendered(home.body, home.path, base, sections, true)
        : null,
    [base, home, sections],
  );

  const homeTitle = base.title;
  const lead = base.description;
  const empty = sections.every((section) => section.notes.length === 0) && !home;

  return (
    <SiteShell
      {...shell}
      base={base}
      sections={sections}
      current={null}
      toc={rendered?.toc ?? []}
      open={open}
    >
      <div className="site-page">
        <div className="site-kicker">Документация</div>
        <h1 className="site-h1">{homeTitle}</h1>
        {lead && <p className="site-lead">{lead}</p>}
        <NoteMeta updatedAt={base.updatedAt} count={formatCount(base.notesCount)} />
        {home && rendered ? (
          <div className="markdown site-markdown" dangerouslySetInnerHTML={{ __html: rendered.html }} />
        ) : (
          <div className="site-empty-home">
            <p>
              {empty
                ? 'В базе пока нет опубликованных заметок.'
                : 'Главная страница ещё не опубликована. Начните с любого раздела в меню.'}
            </p>
            {!empty && (
              <div className="site-sections">
                {sections
                  .filter((section) => section.notes.length > 0)
                  .map((section) => (
                    <div className="site-section" key={section.id}>
                      <h2>{section.title}</h2>
                      <div className="site-section-links">
                        {section.notes.map((note) => (
                          <a
                            key={note.id}
                            href={`/pub/${encodeURIComponent(base.slug)}/n/${encodePath(note.path)}`}
                            onClick={open({ kind: 'pub-note', slug: base.slug, path: note.path })}
                          >
                            {note.title}
                          </a>
                        ))}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </div>
    </SiteShell>
  );
}

function NotePage({ base, sections, open, data, ...shell }: ShellProps & { data: PublicNotePage }) {
  const { note, section, prev, next } = data;
  const homeAvailable = base.notesCount > sections.reduce((sum, item) => sum + item.notes.length, 0);
  const rendered = useMemo(
    () => prepareRendered(note.body, note.path, base, sections, homeAvailable),
    [base, homeAvailable, note.body, note.path, sections],
  );

  return (
    <SiteShell
      {...shell}
      base={base}
      sections={sections}
      current={note.path}
      toc={rendered.toc}
      open={open}
      pager={
        <div className="site-pager">
          {prev && <PagerLink note={prev} slug={base.slug} open={open} />}
          {next && <PagerLink note={next} slug={base.slug} open={open} next />}
        </div>
      }
    >
      <article className="site-article">
        <div className="site-crumbs">
          <a
            href={`/pub/${encodeURIComponent(base.slug)}`}
            onClick={open({ kind: 'pub-contents', slug: base.slug })}
          >
            Главная
          </a>
          <span aria-hidden="true">/</span>
          <span>{section.title}</span>
        </div>
        <h1 className="site-h1">{note.title}</h1>
        <NoteMeta updatedAt={note.updatedAt} minutes={rendered.minutes} />
        <div className="markdown site-markdown" dangerouslySetInnerHTML={{ __html: rendered.html }} />
      </article>
    </SiteShell>
  );
}

function PagerLink({
  note,
  slug,
  open,
  next = false,
}: {
  note: PublicNoteRef;
  slug: string;
  open: OpenFn;
  next?: boolean;
}) {
  return (
    <a
      className={`site-pager-link${next ? ' next' : ''}`}
      href={`/pub/${encodeURIComponent(slug)}/n/${encodePath(note.path)}`}
      onClick={open({ kind: 'pub-note', slug, path: note.path })}
    >
      <small>{next ? 'Следующая' : 'Предыдущая'}</small>
      <strong>{note.title}</strong>
    </a>
  );
}

function Highlight({ text, query }: { text: string; query: string }) {
  const needle = query.trim();
  if (!needle) return <>{text}</>;
  const lower = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let index = lower.indexOf(lowerNeedle);
  while (index >= 0) {
    if (index > cursor) parts.push(text.slice(cursor, index));
    parts.push(
      <mark key={`${index}-${parts.length}`}>{text.slice(index, index + needle.length)}</mark>,
    );
    cursor = index + needle.length;
    index = lower.indexOf(lowerNeedle, cursor);
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}

function SearchPalette({
  base,
  navigate,
  onClose,
}: {
  base: PublicBaseMeta;
  navigate: (route: Route, options?: { replace?: boolean }) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicSearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [searched, setSearched] = useState('');

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setError(null);
      setLoading(false);
      setSearched('');
      return;
    }
    if (query.trim().length < 2) {
      setResults([]);
      setError(null);
      setLoading(false);
      setSearched('');
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      api
        .publicSearch(base.slug, query.trim())
        .then((data) => {
          if (!alive) return;
          setResults(data.results);
          setActive(0);
          setSearched(data.query);
          setLoading(false);
        })
        .catch((reason: unknown) => {
          if (!alive) return;
          setResults([]);
          setError(describeError(reason));
          setLoading(false);
        });
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [base.slug, query]);

  const select = (hit: PublicSearchHit) => {
    const route: Route =
      hit.path === base.homePath
        ? { kind: 'pub-contents', slug: base.slug }
        : { kind: 'pub-note', slug: base.slug, path: hit.path };
    onClose();
    navigate(route);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((current) => (results.length ? (current + 1) % results.length : 0));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((current) =>
        results.length ? (current - 1 + results.length) % results.length : 0,
      );
      return;
    }
    if (event.key === 'Enter' && results[active]) {
      event.preventDefault();
      select(results[active]);
    }
  };

  return (
    <div className="site-palette-layer" role="presentation" onMouseDown={onClose}>
      <div
        className="site-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Поиск по базе"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="site-palette-query">
          <SearchGlyph />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Поиск по опубликованным заметкам…"
            aria-label="Поиск по базе"
            autoComplete="off"
            spellCheck={false}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="site-palette-results">
          {query.trim().length > 0 && query.trim().length < 2 && (
            <div className="site-palette-note">Введите хотя бы два символа.</div>
          )}
          {query.trim().length >= 2 && loading && (
            <div className="site-palette-note">
              <IconSpinner className="spin" /> Ищу…
            </div>
          )}
          {error && <div className="site-palette-note site-palette-error">{error}</div>}
          {!loading && !error && searched && results.length === 0 && (
            <div className="site-palette-note">
              Ничего не нашлось по запросу «{searched}». Попробуйте другие слова.
            </div>
          )}
          {results.map((hit, index) => (
            <a
              key={hit.path}
              className={`site-hit${index === active ? ' on' : ''}`}
              href={
                hit.path === base.homePath
                  ? `/pub/${encodeURIComponent(base.slug)}`
                  : `/pub/${encodeURIComponent(base.slug)}/n/${encodePath(hit.path)}`
              }
              onMouseEnter={() => setActive(index)}
              onClick={(event) => {
                event.preventDefault();
                select(hit);
              }}
            >
              <span className="site-hit-path">
                {hit.path === base.homePath
                  ? 'Главная'
                  : (hit.section ?? 'Опубликованная заметка')}
              </span>
              <strong>
                <Highlight text={hit.title} query={query} />
              </strong>
              {hit.snippet && (
                <span className="site-hit-snippet">
                  <Highlight text={hit.snippet} query={query} />
                </span>
              )}
            </a>
          ))}
        </div>
        <div className="site-palette-foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> выбрать
          </span>
          <span>
            <kbd>Enter</kbd> открыть
          </span>
          <span className="site-palette-foot-text">Ищет только по опубликованным заметкам</span>
        </div>
      </div>
    </div>
  );
}
