import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { TreeSkeleton } from './Skeletons';
import type { TreeNode } from '../types';
import {
  BookIcon,
  ChevronIcon,
  FileIcon,
  FolderIcon,
  FolderPlusIcon,
  GearIcon,
  HealthIcon,
  HistoryIcon,
  HomeIcon,
  PagesIcon,
  RouteIcon,
  SearchIcon,
  StarIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
  XIcon,
} from '../icons';

type Props = {
  tree: TreeNode[];
  openDirs: Set<string>;
  activePath: string | null;
  activeDir: string;
  onSelectDir: (dir: string) => void;
  loading: boolean;
  notesCount: number;
  notesOnly: boolean;
  onToggleNotesOnly: () => void;
  onToggle: (path: string) => void;
  onOpen: (path: string) => void;
  onCreateNote: (dir: string) => void;
  onCreateFolder: (dir: string) => void;
  onRename: (path: string) => void;
  onDelete: (path: string) => void;
  onMove: (from: string, toDir: string) => void;
  onCopyToOrganization?: (path: string, kind: 'note' | 'folder') => void;
  onCreateInstruction: (dir: string) => void;
  vaultName: string;
  onVaultSettings: () => void;
  revealedPath: string | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onResizeStart: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onResizeReset: () => void;
  onCollapseAll: () => void;
  view: 'home' | 'all' | 'instructions' | 'favorites' | 'search' | 'health' | 'activity' | 'note';
  onOpenHome: () => void;
  onOpenAll: () => void;
  onOpenInstructions: () => void;
  onOpenFavorites: () => void;
  favoritesCount: number;
  onOpenSearch: () => void;
  onOpenHealth: () => void;
  onOpenActivity: () => void;
};

type MenuState = { node: TreeNode | null; x: number; y: number } | null;

export function Sidebar({
  tree,
  openDirs,
  activePath,
  activeDir,
  onSelectDir,
  loading,
  notesCount,
  notesOnly,
  onToggleNotesOnly,
  onToggle,
  onOpen,
  onCreateNote,
  onCreateFolder,
  onRename,
  onDelete,
  onMove,
  onCopyToOrganization,
  onCreateInstruction,
  vaultName,
  onVaultSettings,
  revealedPath,
  mobileOpen,
  onCloseMobile,
  onResizeStart,
  onResizeReset,
  onCollapseAll,
  view,
  onOpenHome,
  onOpenAll,
  onOpenInstructions,
  onOpenFavorites,
  favoritesCount,
  onOpenSearch,
  onOpenHealth,
  onOpenActivity,
}: Props) {
  const [menu, setMenu] = useState<MenuState>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [dropDir, setDropDir] = useState<string | null>(null);

  useEffect(() => {
    if (!revealedPath) return;
    const node = document.querySelector<HTMLElement>(
      `[data-tree-path="${CSS.escape(revealedPath)}"]`,
    );
    node?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [revealedPath]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setMenu(null);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const nextX = Math.max(8, Math.min(menu.x, window.innerWidth - rect.width - 8));
    const nextY = Math.max(8, Math.min(menu.y, window.innerHeight - rect.height - 8));
    if (nextX !== menu.x || nextY !== menu.y) {
      setMenu({ ...menu, x: nextX, y: nextY });
    }
  }, [menu]);

  function openMenu(event: MouseEvent, node: TreeNode) {
    event.preventDefault();
    event.stopPropagation();
    setMenu({
      node,
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 8)),
    });
  }

  function openPanelMenu(event: MouseEvent) {
    event.preventDefault();
    const target = event.target as HTMLElement;
    if (target.closest('.tree-row, .context-menu')) return;
    if (target.closest('.tree-root')) onSelectDir('');
    setMenu({
      node: null,
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - 8)),
    });
  }

  function handleRootDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    const from = event.dataTransfer.getData('text/plain');
    setDropDir(null);
    if (!from) return;
    const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '';
    if (dir !== '') onMove(from, '');
  }

  return (
    <aside
      className={mobileOpen ? 'sidebar mobile-open' : 'sidebar'}
      onContextMenu={openPanelMenu}
    >
      <div className="side-nav">
        <button className={view === 'home' ? 'side-nav-item active' : 'side-nav-item'} onClick={onOpenHome}>
          <HomeIcon /> Обзор
        </button>
        <button className={view === 'all' ? 'side-nav-item active' : 'side-nav-item'} onClick={onOpenAll}>
          <PagesIcon /> Все страницы
          <span>{notesCount}</span>
        </button>
        <button
          className={view === 'instructions' ? 'side-nav-item active' : 'side-nav-item'}
          onClick={onOpenInstructions}
        >
          <RouteIcon /> Инструкции
        </button>
        <button
          className={view === 'favorites' ? 'side-nav-item active' : 'side-nav-item'}
          onClick={onOpenFavorites}
        >
          <StarIcon /> Избранное
          {favoritesCount > 0 && <span>{favoritesCount}</span>}
        </button>
        <button
          className={view === 'search' ? 'side-nav-item active' : 'side-nav-item'}
          onClick={onOpenSearch}
        >
          <SearchIcon /> Поиск
        </button>
        <button
          className={view === 'activity' ? 'side-nav-item active' : 'side-nav-item'}
          onClick={onOpenActivity}
        >
          <HistoryIcon /> Недавние изменения
        </button>
        <button
          className={view === 'health' ? 'side-nav-item active' : 'side-nav-item'}
          onClick={onOpenHealth}
        >
          <HealthIcon /> Состояние
        </button>
      </div>

      <div className="side-head">
        <span className="side-title">Файлы</span>
        <span className="side-count">{notesCount}</span>
        <button
          className={notesOnly ? 'md-filter active' : 'md-filter'}
          aria-pressed={notesOnly}
          onClick={onToggleNotesOnly}
          title={notesOnly ? 'Показать все файлы' : 'Показывать только .md-заметки'}
        >
          .md
        </button>
        <span className="grow" />
        <button
          className="icon-btn mobile-side-close"
          onClick={onCloseMobile}
          aria-label="Закрыть файлы"
        >
          <XIcon />
        </button>
        <button
          className="icon-btn"
          onClick={() => onCreateFolder(activeDir)}
          title={activeDir ? `Новая папка в «${activeDir}»` : 'Новая папка в корне'}
        >
          <FolderPlusIcon />
        </button>
        <button
          className="icon-btn"
          onClick={() => onCreateNote(activeDir)}
          title={activeDir ? `Новая заметка в «${activeDir}»` : 'Новая заметка в корне'}
        >
          <PlusIcon />
        </button>
      </div>

      <div
        className="tree"
        onDragOver={(event) => event.preventDefault()}
        onDrop={handleRootDrop}
      >
        <button
          className={`tree-root${activeDir === '' ? ' active' : ''}${
            dropDir === '__root__' ? ' drop-target' : ''
          }`}
          onClick={() => onSelectDir('')}
          onDragOver={(event) => {
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = 'move';
            setDropDir('__root__');
          }}
          onDragLeave={() => setDropDir(null)}
          onDrop={handleRootDrop}
          title={`${vaultName}: корень репозитория — создавать заметки и папки здесь`}
        >
          <FolderIcon className="row-icon" />
          <span className="row-name">{vaultName}</span>
        </button>

        {loading ? (
          <TreeSkeleton />
        ) : tree.length === 0 ? (
          <div className="tree-state">
            {notesOnly ? 'В репозитории нет .md-заметок' : 'В репозитории пока нет файлов'}
          </div>
        ) : (
          tree.map((node) => (
            <TreeItem
              key={node.path}
              node={node}
              depth={0}
              openDirs={openDirs}
              activePath={activePath}
              activeDir={activeDir}
              onSelectDir={onSelectDir}
              onToggle={onToggle}
              onOpen={onOpen}
              onMenu={openMenu}
              onRename={onRename}
              onDelete={onDelete}
              onMove={onMove}
              dropDir={dropDir}
              setDropDir={setDropDir}
              revealedPath={revealedPath}
            />
          ))
        )}
      </div>

      <button className="side-vault" onClick={onVaultSettings} title="Настройки репозитория">
        <FolderIcon />
        <span className="side-vault-name">{vaultName}</span>
        <GearIcon className="side-vault-gear" />
      </button>

      <div className="side-foot">
        <span className="state-dot ok" />
        <span>git · markdown</span>
      </div>

      <div
        className="resize-handle sidebar-resize"
        onPointerDown={onResizeStart}
        onDoubleClick={onResizeReset}
        title="Потяните, чтобы изменить ширину. Двойной клик — сброс"
      />

      {menu && createPortal(
        <div
          ref={menuRef}
          className="context-menu"
          style={{ left: menu.x, top: menu.y }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          {menu.node ? (
            <>
              {menu.node.type === 'dir' && (
                <>
                  <button
                    onClick={() => {
                      onCreateNote(menu.node!.path);
                      setMenu(null);
                    }}
                  >
                    <PlusIcon /> Новая заметка здесь
                  </button>
                  <button
                    onClick={() => {
                      onCreateFolder(menu.node!.path);
                      setMenu(null);
                    }}
                  >
                    <FolderPlusIcon /> Новая папка здесь
                  </button>
                  <button
                    onClick={() => {
                      onCreateInstruction(menu.node!.path);
                      setMenu(null);
                    }}
                  >
                    <RouteIcon /> Новая инструкция здесь
                  </button>
                  <div className="context-sep" />
                </>
              )}
              <button
                onClick={() => {
                  onCollapseAll();
                  setMenu(null);
                }}
              >
                <ChevronIcon /> Свернуть все папки
              </button>
              <button
                onClick={() => {
                  onRename(menu.node!.path);
                  setMenu(null);
                }}
              >
                <PencilIcon /> Переименовать <kbd>F2</kbd>
              </button>
              {menu.node.path.includes('/') && (
                <button
                  onClick={() => {
                    onMove(menu.node!.path, '');
                    setMenu(null);
                  }}
                >
                  <FolderIcon /> Переместить в корень
                </button>
              )}
              {onCopyToOrganization &&
                (menu.node.type === 'dir' || /\.md$/i.test(menu.node.path)) && (
                  <button
                    onClick={() => {
                      onCopyToOrganization(
                        menu.node!.path,
                        menu.node!.type === 'dir' ? 'folder' : 'note',
                      );
                      setMenu(null);
                    }}
                  >
                    <BookIcon />{' '}
                    {menu.node.type === 'dir'
                      ? 'Скопировать папку в организацию'
                      : 'Скопировать в организацию'}
                  </button>
                )}
              {menu.node.type !== 'dir' && (
                <button
                  onClick={() => {
                    const dir = menu.node!.path.includes('/')
                      ? menu.node!.path.slice(0, menu.node!.path.lastIndexOf('/'))
                      : '';
                    onCreateInstruction(dir);
                    setMenu(null);
                  }}
                >
                  <RouteIcon /> Новая инструкция в этой папке
                </button>
              )}
              <button
                className="danger"
                onClick={() => {
                  onDelete(menu.node!.path);
                  setMenu(null);
                }}
              >
                <TrashIcon /> Удалить
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  onCreateNote(activeDir);
                  setMenu(null);
                }}
              >
                <PlusIcon /> Новая заметка {activeDir ? `в «${activeDir}»` : 'в корне'}
              </button>
              <button
                onClick={() => {
                  onCreateFolder(activeDir);
                  setMenu(null);
                }}
              >
                <FolderPlusIcon /> Новая папка {activeDir ? `в «${activeDir}»` : 'в корне'}
              </button>
              <button
                onClick={() => {
                  onCreateInstruction(activeDir);
                  setMenu(null);
                }}
              >
                <RouteIcon /> Новая инструкция {activeDir ? `в «${activeDir}»` : 'в корне'}
              </button>
              <div className="context-sep" />
              <button
                onClick={() => {
                  onCollapseAll();
                  setMenu(null);
                }}
              >
                <ChevronIcon /> Свернуть все папки
              </button>
              <button
                onClick={() => {
                  onVaultSettings();
                  setMenu(null);
                }}
              >
                <GearIcon /> Настройки репозитория
              </button>
            </>
          )}
        </div>,
        document.body,
      )}
    </aside>
  );
}

type ItemProps = {
  node: TreeNode;
  depth: number;
  openDirs: Set<string>;
  activePath: string | null;
  activeDir: string;
  onSelectDir: (dir: string) => void;
  onToggle: (path: string) => void;
  onOpen: (path: string) => void;
  onMenu: (event: MouseEvent, node: TreeNode) => void;
  onRename: (path: string) => void;
  onDelete: (path: string) => void;
  onMove: (from: string, toDir: string) => void;
  dropDir: string | null;
  setDropDir: (path: string | null) => void;
  revealedPath: string | null;
};

function TreeItem({
  node,
  depth,
  openDirs,
  activePath,
  activeDir,
  onSelectDir,
  onToggle,
  onOpen,
  onMenu,
  onRename,
  onDelete,
  onMove,
  dropDir,
  setDropDir,
  revealedPath,
}: ItemProps) {
  const [dragging, setDragging] = useState(false);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'F2') {
      event.preventDefault();
      onRename(node.path);
    }
  };

  const dragProps = {
    draggable: true,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      setDragging(true);
      event.dataTransfer.setData('text/plain', node.path);
      event.dataTransfer.effectAllowed = 'move';
    },
    onDragEnd: () => setDragging(false),
    onContextMenu: (event: MouseEvent) => onMenu(event, node),
  };

  if (node.type === 'dir') {
    const open = openDirs.has(node.path);
    const isDropTarget = dropDir === node.path;

    return (
      <div className="tree-group">
        <button
          className={`tree-row dir${isDropTarget ? ' drop-target' : ''}${
            activeDir === node.path ? ' selected' : ''
          }${revealedPath === node.path ? ' revealed' : ''}${dragging ? ' dragging' : ''}`}
          style={{ paddingLeft: 6 + depth * 14 }}
          onClick={() => {
            onSelectDir(node.path);
            onToggle(node.path);
          }}
          aria-expanded={open}
          title={node.path}
          data-tree-path={node.path}
          onKeyDown={onKeyDown}
          {...dragProps}
          onDragOver={(event) => {
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = 'move';
            setDropDir(node.path);
          }}
          onDragLeave={() => setDropDir(null)}
          onDrop={(event) => {
            event.preventDefault();
            event.stopPropagation();
            const from = event.dataTransfer.getData('text/plain');
            setDropDir(null);
            if (!from || from === node.path) return;
            if (node.path.startsWith(`${from}/`)) return;
            const currentDir = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '';
            if (currentDir === node.path) return;
            onMove(from, node.path);
          }}
        >
          <span className={open ? 'twisty open' : 'twisty'}>
            <ChevronIcon />
          </span>
          <FolderIcon className="row-icon" />
          <span className="row-name">{node.name}</span>
        </button>
        {open &&
          node.children?.map((child) => (
            <TreeItem
              key={child.path}
              node={child}
              depth={depth + 1}
              openDirs={openDirs}
              activePath={activePath}
              activeDir={activeDir}
              onSelectDir={onSelectDir}
              onToggle={onToggle}
              onOpen={onOpen}
              onMenu={onMenu}
              onRename={onRename}
              onDelete={onDelete}
              onMove={onMove}
              dropDir={dropDir}
              setDropDir={setDropDir}
              revealedPath={revealedPath}
            />
          ))}
      </div>
    );
  }

  const active = activePath === node.path;
  return (
    <button
      className={`tree-row file${active ? ' active' : ''}${
        revealedPath === node.path ? ' revealed' : ''
      }${node.noteType ? ` note-type-${node.noteType}` : ''}${dragging ? ' dragging' : ''}`}
      style={{ paddingLeft: 6 + depth * 14 + 18 }}
      onClick={() => onOpen(node.path)}
      title={node.path}
      data-tree-path={node.path}
      onKeyDown={onKeyDown}
      {...dragProps}
    >
      {node.noteType === 'instruction' || node.noteType === 'route' ? (
        <RouteIcon className="row-icon instruction-icon" />
      ) : (
        <FileIcon className="row-icon" />
      )}
      <span className="row-name">{node.name}</span>
      {node.type === 'file' && <span className="row-ext">файл</span>}
    </button>
  );
}
