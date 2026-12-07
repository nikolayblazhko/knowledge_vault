import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import type { TreeNode } from '../types';
import {
  ChevronIcon,
  FileIcon,
  FolderIcon,
  RouteIcon,
} from '../icons';
import { TreeSkeleton } from './Skeletons';

type Props = {
  tree: TreeNode[];
  openDirs: Set<string>;
  activePath: string | null;
  activeDir: string;
  loading: boolean;
  notesOnly: boolean;
  vaultName: string;
  dropDir: string | null;
  setDropDir: (path: string | null) => void;
  revealedPath: string | null;
  onSelectDir: (dir: string) => void;
  onToggle: (path: string) => void;
  onOpen: (path: string) => void;
  onMenu: (event: MouseEvent, node: TreeNode) => void;
  onRename: (path: string) => void;
  onDelete: (path: string) => void;
  onMove: (from: string, toDir: string) => void;
};

type ItemProps = Omit<Props, 'tree' | 'loading' | 'notesOnly' | 'vaultName'> & {
  node: TreeNode;
  depth: number;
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
          <span className={open ? 'twisty open' : 'twisty'}><ChevronIcon /></span>
          <FolderIcon className="row-icon" />
          <span className="row-name">{node.name}</span>
        </button>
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

type Row = { node: TreeNode; depth: number };

function flattenTree(nodes: TreeNode[], openDirs: Set<string>, depth = 0): Row[] {
  const rows: Row[] = [];
  for (const node of nodes) {
    rows.push({ node, depth });
    if (node.type === 'dir' && openDirs.has(node.path) && node.children?.length) {
      rows.push(...flattenTree(node.children, openDirs, depth + 1));
    }
  }
  return rows;
}

export function FileTree({
  tree,
  openDirs,
  activePath,
  activeDir,
  loading,
  notesOnly,
  vaultName,
  dropDir,
  setDropDir,
  revealedPath,
  onSelectDir,
  onToggle,
  onOpen,
  onMenu,
  onRename,
  onDelete,
  onMove,
}: Props) {
  const rows = useMemo(() => flattenTree(tree, openDirs), [tree, openDirs]);
  const [visibleCount, setVisibleCount] = useState(200);
  const moreRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setVisibleCount(200);
  }, [tree, notesOnly]);

  const forceAll = Boolean(revealedPath);
  const visibleRows = forceAll ? rows : rows.slice(0, visibleCount);
  const hidden = rows.length - visibleRows.length;

  useEffect(() => {
    const element = moreRef.current;
    if (!element || hidden <= 0) return;
    const root = element.closest('.tree');
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((count) => count + 200);
        }
      },
      { root, rootMargin: '120px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [hidden]);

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
    <div className="tree" onDragOver={(event) => event.preventDefault()} onDrop={handleRootDrop}>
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
        <>
          {visibleRows.map(({ node, depth }) => (
            <TreeItem
              key={node.path}
              node={node}
              depth={depth}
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
          {hidden > 0 && (
            <button
              ref={moreRef}
              className="tree-more"
              onClick={() => setVisibleCount((count) => count + 200)}
            >
              Показать ещё {Math.min(200, hidden)}
            </button>
          )}
        </>
      )}
    </div>
  );
}
