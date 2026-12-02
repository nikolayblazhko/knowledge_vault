import type { TreeNode } from '../types';
import { ChevronIcon, FileIcon, FolderIcon, PlusIcon } from '../icons';

type Props = {
  tree: TreeNode[];
  openDirs: Set<string>;
  activePath: string | null;
  loading: boolean;
  notesCount: number;
  notesOnly: boolean;
  onToggleNotesOnly: () => void;
  onToggle: (path: string) => void;
  onOpen: (path: string) => void;
  onCreate: () => void;
};

export function Sidebar({
  tree,
  openDirs,
  activePath,
  loading,
  notesCount,
  notesOnly,
  onToggleNotesOnly,
  onToggle,
  onOpen,
  onCreate,
}: Props) {
  return (
    <aside className="sidebar">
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
        <button className="icon-btn" onClick={onCreate} title="Новая заметка">
          <PlusIcon />
        </button>
      </div>

      <div className="tree">
        {loading ? (
          <div className="tree-state">Загрузка дерева…</div>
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
              onToggle={onToggle}
              onOpen={onOpen}
            />
          ))
        )}
      </div>

      <div className="side-foot">
        <span className="state-dot ok" />
        <span>git · markdown</span>
      </div>
    </aside>
  );
}

type ItemProps = {
  node: TreeNode;
  depth: number;
  openDirs: Set<string>;
  activePath: string | null;
  onToggle: (path: string) => void;
  onOpen: (path: string) => void;
};

function TreeItem({ node, depth, openDirs, activePath, onToggle, onOpen }: ItemProps) {
  if (node.type === 'dir') {
    const open = openDirs.has(node.path);
    return (
      <div className="tree-group">
        <button
          className="tree-row dir"
          style={{ paddingLeft: 6 + depth * 14 }}
          onClick={() => onToggle(node.path)}
          aria-expanded={open}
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
              onToggle={onToggle}
              onOpen={onOpen}
            />
          ))}
      </div>
    );
  }

  const active = activePath === node.path;
  return (
    <button
      className={active ? 'tree-row file active' : 'tree-row file'}
      style={{ paddingLeft: 6 + depth * 14 + 18 }}
      onClick={() => onOpen(node.path)}
      title={node.path}
    >
      <FileIcon className="row-icon" />
      <span className="row-name">{node.title || node.name}</span>
      {node.type === 'file' && <span className="row-ext">файл</span>}
    </button>
  );
}
