import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { SearchResult, Workspace } from '../types';
import { FileIcon, SearchIcon } from '../icons';
import { TERMS } from '../i18n';

type NoteEntry = { path: string; name: string };

type Props = {
  vaultId: string;
  notes: NoteEntry[];
  notesOnly: boolean;
  workspaces: Workspace[];
  workspaceId: string;
  onOpenNote: (path: string) => void;
  onNewNote: () => void;
  onNewFolder: () => void;
  onSync: () => void;
  onHistory: () => void;
  onToggleMode: () => void;
  onToggleNotesOnly: () => void;
  onConnect: () => void;
  onSettings: () => void;
  onVaultSettings: () => void;
  onFocusMode: () => void;
  onSwitchWorkspace: (workspaceId: string) => void;
  onToggleTheme: () => void;
};

type Mode = 'search' | 'quick' | 'commands' | 'palette';

type Item = {
  key: string;
  title: string;
  path?: string;
  snippet?: string;
  hint?: string;
  kind: 'command' | 'note';
  section?: 'commands' | 'notes';
  run: () => void;
};

type Command = {
  key: string;
  title: string;
  hint: string;
  keywords: string;
  run: () => void;
};

function fuzzyScore(haystack: string, needle: string): number {
  const text = haystack.toLowerCase();
  const query = needle.toLowerCase();
  const direct = text.indexOf(query);
  if (direct >= 0) return 1000 - direct + (direct === 0 ? 500 : 0);

  let index = 0;
  let score = 0;
  for (const char of text) {
    if (char === query[index]) {
      index += 1;
      score += 1;
      if (index === query.length) break;
    }
  }
  return index === query.length ? score : 0;
}

function filterCommands(commands: Command[], query: string): Command[] {
  const text = query.trim().toLowerCase();
  if (!text) return commands;
  return commands
    .map((command) => ({
      command,
      score: fuzzyScore(`${command.title} ${command.keywords}`, text),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.command);
}

export function SearchBox({
  vaultId,
  notes,
  notesOnly,
  workspaces,
  workspaceId,
  onOpenNote,
  onNewNote,
  onNewFolder,
  onSync,
  onHistory,
  onToggleMode,
  onToggleNotesOnly,
  onConnect,
  onSettings,
  onVaultSettings,
  onFocusMode,
  onSwitchWorkspace,
  onToggleTheme,
}: Props) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('search');
  const [value, setValue] = useState('');
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const requestRef = useRef(0);

  const commands: Command[] = useMemo(
    () => [
      {
        key: 'new-note',
        title: 'Новая заметка',
        hint: 'в текущей папке',
        keywords: 'create note файл',
        run: onNewNote,
      },
      {
        key: 'new-folder',
        title: 'Новая папка',
        hint: 'в текущей папке',
        keywords: 'create folder каталог',
        run: onNewFolder,
      },
      {
        key: 'sync',
        title: 'Синхронизировать с remote',
        hint: '↻',
        keywords: 'pull push git',
        run: onSync,
      },
      {
        key: 'history',
        title: 'История версий заметки',
        hint: 'diff, restore',
        keywords: 'history git версии',
        run: onHistory,
      },
      {
        key: 'mode',
        title: 'Переключить режим редактора',
        hint: 'Ctrl+E',
        keywords: 'reading live source режим',
        run: onToggleMode,
      },
      {
        key: 'notes-only',
        title: notesOnly ? 'Показать все файлы' : 'Показать только .md',
        hint: notesOnly ? 'вложения снова видны' : 'скрыть вложения',
        keywords: 'filter md фильтр файлы',
        run: onToggleNotesOnly,
      },
      {
        key: 'settings',
        title: 'Настройки',
        hint: 'Ctrl+,',
        keywords: 'settings настройки профиль',
        run: onSettings,
      },
      ...workspaces
        .filter((workspace) => workspace.id !== workspaceId)
        .map((workspace) => ({
          key: `workspace-${workspace.id}`,
          title: `Переключить на «${workspace.name}»`,
          hint: workspace.kind === 'personal' ? 'личное' : TERMS.organizationLower,
          keywords: `workspace switch пространство ${workspace.name}`,
          run: () => onSwitchWorkspace(workspace.id),
        })),
      {
        key: 'theme',
        title: 'Переключить тему',
        hint: 'тёмная / светлая',
        keywords: 'theme dark light тема тёмная светлая оформление',
        run: onToggleTheme,
      },
      {
        key: 'focus-mode',
        title: 'Режим фокуса',
        hint: 'Ctrl+Shift+F',
        keywords: 'focus фокус zen',
        run: onFocusMode,
      },
      {
        key: 'vault-settings',
        title: `Настройки ${TERMS.repositoryGenitive}`,
        hint: TERMS.repositoryLower,
        keywords: `vault repo remote ssh настройки ${TERMS.repositoryLower}`,
        run: onVaultSettings,
      },
      {
        key: 'connect',
        title: `Подключить ${TERMS.repositoryLower}`,
        hint: 'HTTPS или SSH',
        keywords: 'repo git remote подключить',
        run: onConnect,
      },
    ],
    [
      notesOnly,
      workspaces,
      workspaceId,
      onNewNote,
      onNewFolder,
      onSync,
      onHistory,
      onToggleMode,
      onToggleNotesOnly,
      onConnect,
      onSettings,
      onVaultSettings,
      onFocusMode,
      onSwitchWorkspace,
      onToggleTheme,
    ],
  );

  function focusInput(nextMode: Mode) {
    setMode(nextMode);
    setOpen(true);
    setValue('');
    setActiveIndex(0);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        focusInput('palette');
      } else if (mod && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        focusInput('quick');
      } else if (mod && event.key.toLowerCase() === 'p') {
        event.preventDefault();
        focusInput('commands');
      } else if (event.key === 'Escape' && open) {
        setOpen(false);
        inputRef.current?.blur();
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open]);

  useEffect(() => {
    const handler = (event: Event) => {
      const mode = (event as CustomEvent<Mode>).detail;
      focusInput(
        mode === 'quick' || mode === 'commands' || mode === 'palette' ? mode : 'search',
      );
    };
    window.addEventListener('vault:search', handler);
    return () => window.removeEventListener('vault:search', handler);
    // focusInput only uses stable setters and refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!open) return;

    const handler = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  useEffect(() => {
    if (!open || mode !== 'search') {
      setResults(null);
      setLoading(false);
      return;
    }

    const text = value.trim();
    if (text.length < 2) {
      setResults(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    const request = requestRef.current + 1;
    requestRef.current = request;

    const timer = window.setTimeout(() => {
      api
        .search(vaultId, text)
        .then((response) => {
          if (request === requestRef.current) setResults(response.results);
        })
        .catch(() => {
          if (request === requestRef.current) setResults([]);
        })
        .finally(() => {
          if (request === requestRef.current) setLoading(false);
        });
    }, 170);

    return () => window.clearTimeout(timer);
  }, [value, open, mode, vaultId]);

  useEffect(() => {
    setActiveIndex(0);
  }, [value, mode]);

  const quickNotes = useMemo(() => {
    const query = value.trim();
    if (!query) return notes.slice(0, 10);
    return notes
      .map((note) => ({ note, score: fuzzyScore(`${note.name} ${note.path}`, query) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((entry) => entry.note);
  }, [notes, value]);

  const items: Item[] = useMemo(() => {
    let list: Item[] = [];

    if (mode === 'commands') {
      list = filterCommands(commands, value).map((command) => ({
        key: command.key,
        title: command.title,
        hint: command.hint,
        kind: 'command',
        run: () => {
          setOpen(false);
          command.run();
        },
      }));
    } else if (mode === 'palette') {
      const paletteCommands = commands.filter(
        (command) =>
          command.key === 'new-note' ||
          command.key === 'sync' ||
          command.key === 'settings' ||
          command.key === 'theme' ||
          command.key.startsWith('workspace-'),
      );
      list = [
        ...filterCommands(paletteCommands, value).map((command) => ({
          key: `command:${command.key}`,
          title: command.title,
          hint: command.hint,
          kind: 'command' as const,
          section: 'commands' as const,
          run: () => {
            setOpen(false);
            setValue('');
            command.run();
          },
        })),
        ...quickNotes.map((note) => ({
          key: `note:${note.path}`,
          title: note.name,
          path: note.path,
          kind: 'note' as const,
          section: 'notes' as const,
          run: () => {
            setOpen(false);
            setValue('');
            onOpenNote(note.path);
          },
        })),
      ];
    } else if (mode === 'quick') {
      list = quickNotes.map((note) => ({
        key: note.path,
        title: note.name,
        path: note.path,
        kind: 'note',
        run: () => {
          setOpen(false);
          setValue('');
          onOpenNote(note.path);
        },
      }));
    } else {
      list = (results ?? []).map((result) => ({
        key: result.path,
        title: result.title,
        path: result.path,
        snippet: result.snippet ?? undefined,
        kind: 'note',
        run: () => {
          setOpen(false);
          setValue('');
          onOpenNote(result.path);
        },
      }));
    }

    return list;
  }, [mode, commands, value, quickNotes, results, onOpenNote]);

  useEffect(() => {
    const node = rootRef.current?.querySelector(`[data-index="${activeIndex}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (items.length ? (index + 1) % items.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (items.length ? (index - 1 + items.length) % items.length : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      items[activeIndex]?.run();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      inputRef.current?.blur();
    }
  }

  const placeholder =
    mode === 'commands'
      ? 'Команда…'
      : mode === 'quick'
        ? 'Перейти к заметке…'
        : mode === 'palette'
          ? 'Заметка или команда…'
          : `Поиск по ${TERMS.repositoryDative}…`;

  const sectionTitle =
    mode === 'commands'
      ? 'Команды'
      : mode === 'quick'
        ? 'Заметки'
        : mode === 'palette'
          ? 'Палитра команд'
          : 'Поиск';

  const showEmpty =
    items.length === 0 &&
    !loading &&
    (mode !== 'search' || (value.trim().length >= 2 && results !== null));

  return (
    <div className="search-box" ref={rootRef}>
      <div className={open ? 'search-field open' : 'search-field'}>
        <SearchIcon />
        <input
          ref={inputRef}
          value={value}
          placeholder={placeholder}
          spellCheck={false}
          aria-label="Поиск или команда"
          onFocus={() => {
            setOpen(true);
            if (mode === 'commands' || mode === 'quick' || mode === 'palette') {
              // keep the current mode when refocusing after a command
            } else {
              setMode('search');
            }
          }}
          onChange={(event) => {
            setValue(event.target.value);
            setOpen(true);
            if (mode === 'commands' && event.target.value === '') {
              // stay in the command palette until Escape or another shortcut
            }
          }}
          onKeyDown={handleKeyDown}
        />
        <kbd>{mode === 'commands' ? 'Ctrl+P' : mode === 'quick' ? 'Ctrl+O' : 'Ctrl+K'}</kbd>
      </div>

      {open && (
        <div className="search-dropdown" role="listbox" aria-label={sectionTitle}>
          {mode !== 'palette' && (
            <div className="search-section">
              <span>{sectionTitle}</span>
              {mode === 'search' && value.trim().length >= 2 && (
                <span className="search-count">{loading ? '…' : `${items.length}`}</span>
              )}
            </div>
          )}

          {loading && mode === 'search' && <div className="search-state">Ищу…</div>}

          {mode === 'search' && value.trim().length < 2 && (
            <div className="search-state">
              Введите минимум два символа. <kbd>Ctrl+O</kbd> — переход, <kbd>Ctrl+P</kbd> — команды.
            </div>
          )}

          {showEmpty && (
            <div className="search-state">
              {mode === 'commands' ? 'Команда не найдена' : 'Ничего не найдено'}
            </div>
          )}

          {items.map((item, index) => {
            const showSection =
              mode === 'palette' &&
              (index === 0 || items[index - 1]?.section !== item.section);
            return (
              <Fragment key={`${mode}-${item.key}`}>
                {showSection && (
                  <div className="search-section palette-section">
                    <span>{item.section === 'commands' ? 'Команды' : 'Заметки'}</span>
                    <span className="search-count">
                      {items.filter((entry) => entry.section === item.section).length}
                    </span>
                  </div>
                )}
                <button
                  type="button"
                  data-index={index}
                  className={index === activeIndex ? 'search-item active' : 'search-item'}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={item.run}
                >
                  {item.kind === 'command' ? (
                    <span className="command-mark">›</span>
                  ) : (
                    <FileIcon className="search-item-icon" />
                  )}
                  <span className="search-item-main">
                    <span className="search-item-title">{item.title}</span>
                    {item.path && <span className="search-item-path">{item.path}</span>}
                    {item.snippet && (
                      <span className="search-item-snippet">
                        <Highlight text={item.snippet} />
                      </span>
                    )}
                  </span>
                  {item.hint && <span className="search-item-hint">{item.hint}</span>}
                </button>
              </Fragment>
            );
          })}

          <div className="search-foot">
            <span>↑↓ — выбор</span>
            <span>↵ — открыть</span>
            <span>esc — закрыть</span>
          </div>
        </div>
      )}
    </div>
  );
}

function Highlight({ text }: { text: string }) {
  const parts = text.split(/<<|>>/);
  return (
    <>
      {parts.map((part, index) =>
        part === '' ? null : index % 2 === 1 ? (
          <mark key={index}>{part}</mark>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}
