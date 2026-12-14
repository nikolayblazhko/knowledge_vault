import { useEffect, useMemo, useState } from 'react';
import type { MouseEvent } from 'react';
import {
  api,
  ApiError,
  describeError,
  type PublicContents,
  type PublicNotePage,
  type PublicNoteRef,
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

/** Visitor-facing page of a public knowledge base: contents and article. */
export function PublicBaseView({ slug, notePath, navigate }: Props) {
  const [state, setState] = useState<State>({ kind: 'loading' });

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
  }, [slug, notePath]);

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

  const open = (route: Route) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    navigate(route);
  };

  if (state.kind === 'loading') {
    return (
      <div className="pub">
        <div className="pub-bar">
          <span className="pub-brand">
            <span className="pub-mark">V</span>
            <span className="pub-brand-text">
              <span className="pub-brand-sub">Публичная база знаний</span>
            </span>
          </span>
        </div>
        <div className="pub-loading">
          <IconSpinner className="spin" /> Загружаю базу…
        </div>
      </div>
    );
  }

  if (state.kind === 'error') {
    const missing = state.status === 404;
    return (
      <div className="pub">
        <div className="pub-bar">
          <a className="pub-brand" href="/" onClick={open({ kind: 'home' })}>
            <span className="pub-mark">V</span>
            <span className="pub-brand-text">
              <span className="pub-brand-name">Vault</span>
              <span className="pub-brand-sub">Публичная база знаний</span>
            </span>
          </a>
        </div>
        <div className="pub-error">
          <h1>{missing ? 'База не найдена' : 'Не удалось открыть базу'}</h1>
          <p>
            {missing
              ? 'Такая публичная база не существует или владелец закрыл к ней доступ.'
              : state.message}
          </p>
          <a className="btn" href="/" onClick={open({ kind: 'home' })}>
            На главную
          </a>
        </div>
      </div>
    );
  }

  if (state.kind === 'contents') {
    return (
      <ContentsPage data={state.data} open={open} />
    );
  }

  return <ArticlePage data={state.data} open={open} />;
}

type PageProps = {
  open: (route: Route) => (event: MouseEvent<HTMLAnchorElement>) => void;
};

function Bar({ data, open }: { data: PublicContents['base']; open: PageProps['open'] }) {
  return (
    <header className="pub-bar">
      <a
        className="pub-brand"
        href={`/pub/${encodeURIComponent(data.slug)}`}
        onClick={open({ kind: 'pub-contents', slug: data.slug })}
      >
        <span className="pub-mark">V</span>
        <span className="pub-brand-text">
          <span className="pub-brand-name">{data.title}</span>
          <span className="pub-brand-sub">Публичная база знаний</span>
        </span>
      </a>
      <div className="pub-bar-side">
        {data.publishedAt && (
          <span className="pub-updated">Обновлено {formatDate(data.publishedAt)}</span>
        )}
        <a className="pub-signin" href="/" onClick={open({ kind: 'home' })}>
          Войти в Vault
        </a>
      </div>
    </header>
  );
}

function ContentsPage({
  data,
  open,
}: Pick<PageProps, 'open'> & { data: PublicContents }) {
  const { base, sections } = data;
  return (
    <div className="pub">
      <Bar data={base} open={open} />
      <main className="pub-main">
        <div className="pub-kicker">Публичная база знаний</div>
        <h1 className="pub-title">{base.title}</h1>
        {base.description && <p className="pub-lead">{base.description}</p>}
        <div className="pub-meta">
          <span>{formatCount(base.notesCount)}</span>
          <span className="dot">·</span>
          <span>
            {base.sectionsCount}{' '}
            {base.sectionsCount === 1 ? 'раздел' : base.sectionsCount < 5 ? 'раздела' : 'разделов'}
          </span>
          {base.publishedAt && (
            <>
              <span className="dot">·</span>
              <span>обновлено {formatDate(base.publishedAt)}</span>
            </>
          )}
        </div>
        {sections.length === 0 ? (
          <p className="pub-empty">Владелец ещё не добавил заметки в публичную базу.</p>
        ) : (
          <div className="pub-toc">
            {sections.map((section, index) => (
              <section className="pub-sec" key={section.id}>
                <div className="pub-sec-head">
                  <span className="pub-sec-no">{String(index + 1).padStart(2, '0')}</span>
                  <div>
                    <h2 className="pub-sec-title">{section.title}</h2>
                    {section.description && (
                      <p className="pub-sec-desc">{section.description}</p>
                    )}
                  </div>
                  <span className="pub-sec-count">{formatCount(section.notes.length)}</span>
                </div>
                <ul className="pub-list">
                  {section.notes.map((note) => (
                    <li key={note.id}>
                      <a
                        className="pub-row"
                        href={`/pub/${encodeURIComponent(base.slug)}/n/${encodePath(note.path)}`}
                        onClick={open({
                          kind: 'pub-note',
                          slug: base.slug,
                          path: note.path,
                        })}
                      >
                        <span>
                          <span className="pub-row-title">{note.title}</span>
                          {note.description && (
                            <span className="pub-row-desc">{note.description}</span>
                          )}
                        </span>
                        <span className="pub-row-arrow" aria-hidden="true">
                          →
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </main>
      <Footer base={base} />
    </div>
  );
}

function SideNav({
  base,
  sections,
  current,
  open,
}: {
  base: PublicContents['base'];
  sections: PublicContents['sections'];
  current: string | null;
  open: PageProps['open'];
}) {
  return (
    <nav className="pub-side-nav">
      <a
        className="pub-side-home"
        href={`/pub/${encodeURIComponent(base.slug)}`}
        onClick={open({ kind: 'pub-contents', slug: base.slug })}
      >
        ← Содержание
      </a>
      {sections.map((section) => (
        <div className="pub-side-group" key={section.id}>
          <div className="pub-side-group-title">{section.title}</div>
          {section.notes.map((note) => (
            <a
              key={note.id}
              className={`pub-side-link${note.path === current ? ' active' : ''}`}
              href={`/pub/${encodeURIComponent(base.slug)}/n/${encodePath(note.path)}`}
              onClick={open({ kind: 'pub-note', slug: base.slug, path: note.path })}
            >
              {note.title}
            </a>
          ))}
        </div>
      ))}
    </nav>
  );
}

function ArticlePage({ data, open }: PageProps & { data: PublicNotePage }) {
  const { base, sections, section, note, prev, next } = data;

  const rendered = useMemo(() => {
    const pathSet = new Set<string>();
    for (const item of sections) {
      for (const child of item.notes) pathSet.add(child.path);
    }
    const lower = new Map<string, string>();
    for (const path of pathSet) lower.set(path.toLowerCase(), path);

    const resolve = (raw: string): string | null => {
      const clean = raw.replace(/^\/+/, '');
      const basePath = clean.split('#')[0] ?? '';
      const candidates = [basePath, `${basePath}.md`, `${basePath.replace(/\.md$/i, '')}/index.md`];
      const hit = candidates.find((candidate) => pathSet.has(candidate));
      if (hit) return hit;
      for (const candidate of candidates) {
        const found = lower.get(candidate.toLowerCase());
        if (found) return found;
      }
      return null;
    };

    const html = renderMarkdown(note.body, note.path, '', {
      assetUrl: (path) => api.publicRawUrl(base.slug, path),
      noteUrl: (path) => {
        const target = resolve(path);
        return target ? `/pub/${encodeURIComponent(base.slug)}/n/${encodePath(target)}` : null;
      },
    });

    const dom = new DOMParser().parseFromString(`<div id="pub-root">${html}</div>`, 'text/html');
    const root = dom.getElementById('pub-root');
    const headings = root ? Array.from(root.querySelectorAll('h2, h3')) : [];
    const toc: TocItem[] = headings.map((heading, index) => {
      const id = `pub-h-${index + 1}`;
      heading.id = id;
      return {
        id,
        text: heading.textContent?.trim() ?? '',
        level: heading.tagName === 'H2' ? 2 : 3,
      };
    });
    return { html: root?.innerHTML ?? html, toc };
  }, [base.slug, note.body, note.path, sections]);

  return (
    <div className="pub">
      <Bar data={base} open={open} />
      <div className="pub-read">
        <aside className="pub-side">
          <SideNav base={base} sections={sections} current={note.path} open={open} />
        </aside>

        <article className="pub-article">
          <div className="pub-crumb">
            <a
              href={`/pub/${encodeURIComponent(base.slug)}`}
              onClick={open({ kind: 'pub-contents', slug: base.slug })}
            >
              {base.title}
            </a>
            <span aria-hidden="true">/</span>
            <span>{section.title}</span>
          </div>

          <details className="pub-nav-mobile">
            <summary>Содержание базы</summary>
            <div className="pub-side-nav">
              <SideNav base={base} sections={sections} current={note.path} open={open} />
            </div>
          </details>

          <div className="markdown" dangerouslySetInnerHTML={{ __html: rendered.html }} />

          <nav className="pub-pager" aria-label="Соседние заметки">
            {prev && <PagerLink note={prev} slug={base.slug} open={open} />}
            {next && <PagerLink note={next} slug={base.slug} open={open} next />}
          </nav>
        </article>

        <aside className="pub-rail">
          <div className="pub-rail-title">На странице</div>
          {rendered.toc.length === 0 ? (
            <span className="pub-side-link">Короткая заметка</span>
          ) : (
            rendered.toc.map((item) => (
              <a key={item.id} href={`#${item.id}`} className={`level-${item.level}`}>
                {item.text}
              </a>
            ))
          )}
        </aside>
      </div>
      <Footer base={base} />
    </div>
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
  open: PageProps['open'];
  next?: boolean;
}) {
  return (
    <a
      className={`pub-pager-link${next ? ' next' : ''}`}
      href={`/pub/${encodeURIComponent(slug)}/n/${encodePath(note.path)}`}
      onClick={open({ kind: 'pub-note', slug, path: note.path })}
    >
      <span>{next ? 'Следующая' : 'Предыдущая'}</span>
      <strong>{note.title}</strong>
    </a>
  );
}

function Footer({ base }: { base: PublicContents['base'] }) {
  return (
    <footer className="pub-foot">
      <div className="pub-foot-inner">
        <span>
          {base.vaultName} · {base.workspaceName}
        </span>
        <span>Собрано в Vault</span>
      </div>
    </footer>
  );
}
