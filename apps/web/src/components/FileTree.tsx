import { useCallback, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import type { TreeNode } from '../types';
import {
  ChevronIcon,
  FileIcon,
  FolderIcon,
} from '../icons';
import { TreeSkeleton } from './Skeletons';
import { TERMS } from '../i18n';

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
  onOpenFolder: (path: string) => void;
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
  onOpenFolder,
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
          onClick={(event) => {
            onSelectDir(node.path);
            if ((event.target as HTMLElement).closest('.twisty')) onToggle(node.path);
            else onOpenFolder(node.path);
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
      <FileIcon className="row-icon" />
      <span className="row-name">{node.name}</span>
      {node.type === 'md' && node.published && (
        <span className="row-pub" title="Опубликовано" aria-label="Опубликовано" />
      )}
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
  onOpenFolder,
  onToggle,
  onOpen,
  onMenu,
  onRename,
  onDelete,
  onMove,
}: Props) {
  const rows = useMemo(() => flattenTree(tree, openDirs), [tree, openDirs]);
  const treeRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLButtonElement>(null);
  const [range, setRange] = useState({ start: 0, end: 120 });
  const ROW = 29;
  const OVERSCAN = 8;
  const virtual = rows.length > 200 && !revealedPath;

  const updateRange = useCallback(() => {
    const element = treeRef.current;
    if (!element) return;
    const rootHeight = rootRef.current?.offsetHeight ?? 0;
    const top = Math.max(0, element.scrollTop - rootHeight);
    const start = Math.max(0, Math.floor(top / ROW) - OVERSCAN);
    const end = Math.min(
      rows.length,
      Math.ceil((top + element.clientHeight) / ROW) + OVERSCAN,
    );
    setRange((previous) =>
      previous.start === start && previous.end === end ? previous : { start, end },
    );
  }, [rows.length]);

  useLayoutEffect(() => {
    if (!virtual) return;
    updateRange();
    const element = treeRef.current;
    if (!element) return;
    const observer = new ResizeObserver(updateRange);
    observer.observe(element);
    window.addEventListener('resize', updateRange);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateRange);
    };
  }, [virtual, updateRange]);

  const visibleRows = virtual ? rows.slice(range.start, range.end) : rows;
  const topSpacer = virtual ? range.start * ROW : 0;
  const bottomSpacer = virtual ? Math.max(0, (rows.length - range.end) * ROW) : 0;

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
    <div
      ref={treeRef}
      className="tree"
      onScroll={virtual ? updateRange : undefined}
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleRootDrop}
    >
      <button
        ref={rootRef}
        className={`tree-root${activeDir === '' ? ' active' : ''}${
          dropDir === '__root__' ? ' drop-target' : ''
        }`}
        onClick={() => {
          onSelectDir('');
          onOpenFolder('');
        }}
        onDragOver={(event) => {
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = 'move';
          setDropDir('__root__');
        }}
        onDragLeave={() => setDropDir(null)}
        onDrop={handleRootDrop}
        title={`${vaultName}: корень ${TERMS.repositoryGenitive} — создавать заметки и папки здесь`}
      >
        <FolderIcon className="row-icon" />
        <span className="row-name">{vaultName}</span>
      </button>

      {loading ? (
        <TreeSkeleton />
      ) : tree.length === 0 ? (
        <div className="tree-state">
          {notesOnly ? `В ${TERMS.repositoryPlural} нет .md-заметок` : `В ${TERMS.repositoryPlural} пока нет файлов`}
        </div>
      ) : (
        <>
          {topSpacer > 0 && <div style={{ height: topSpacer }} />}
          {visibleRows.map(({ node, depth }) => (
            <TreeItem
              key={node.path}
              node={node}
              depth={depth}
              openDirs={openDirs}
              activePath={activePath}
              activeDir={activeDir}
              onSelectDir={onSelectDir}
              onOpenFolder={onOpenFolder}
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
          {bottomSpacer > 0 && <div style={{ height: bottomSpacer }} />}
        </>
      )}
    </div>
  );
}
