import type { DragEvent } from 'react';
import type { Tab } from '../types';
import { XIcon } from '../icons';

export type TabDropTarget = { path: string; side: 'before' | 'after' } | null;

type Props = {
  tabs: Tab[];
  activePath: string | null;
  dragTab: string | null;
  dropTarget: TabDropTarget;
  tabElementsRef: { current: Map<string, HTMLDivElement> };
  flipSnapshotRef: { current: Map<string, DOMRect> | null };
  onOpen: (path: string) => void;
  onClose: (path: string) => void;
  onMenu: (path: string, x: number, y: number) => void;
  onDragTab: (path: string | null) => void;
  onDropTarget: (target: TabDropTarget) => void;
  onReorder: (from: string, to: string, side: 'before' | 'after') => void;
};

function dropTargetAt(clientX: number, container: HTMLElement): TabDropTarget {
  const elements = Array.from(container.querySelectorAll<HTMLElement>('.tab'));
  if (elements.length === 0) return null;
  for (const element of elements) {
    const path = element.dataset.tabPath;
    if (!path) continue;
    const rect = element.getBoundingClientRect();
    if (clientX < rect.left + rect.width / 2) return { path, side: 'before' };
  }
  const last = elements[elements.length - 1];
  const path = last?.dataset.tabPath;
  return path ? { path, side: 'after' } : null;
}

export function TabsBar({
  tabs,
  activePath,
  dragTab,
  dropTarget,
  tabElementsRef,
  flipSnapshotRef,
  onOpen,
  onClose,
  onMenu,
  onDragTab,
  onDropTarget,
  onReorder,
}: Props) {
  if (tabs.length <= 1) return null;

  return (
    <div
      className="tabs"
      role="tablist"
      aria-label="Открытые заметки"
      onDragOver={(event) => {
        if (!dragTab) return;
        if ((event.target as HTMLElement).closest('.tab')) return;
        event.preventDefault();
        const target = dropTargetAt(event.clientX, event.currentTarget);
        if (target) onDropTarget(target);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) onDropTarget(null);
      }}
      onDrop={(event) => {
        if (!dragTab) return;
        if ((event.target as HTMLElement).closest('.tab')) return;
        event.preventDefault();
        const target = dropTargetAt(event.clientX, event.currentTarget);
        if (target) onReorder(dragTab, target.path, target.side);
        onDragTab(null);
        onDropTarget(null);
      }}
    >
      {tabs.map((tab) => (
        <div
          key={tab.path}
          ref={(element) => {
            if (element) tabElementsRef.current.set(tab.path, element);
            else tabElementsRef.current.delete(tab.path);
          }}
          className={[
            'tab',
            tab.path === activePath ? 'active' : '',
            dragTab === tab.path ? 'dragging' : '',
            dropTarget?.path === tab.path && dragTab !== tab.path
              ? `drop-${dropTarget.side}`
              : '',
          ]
            .filter(Boolean)
            .join(' ')}
          role="tab"
          aria-selected={tab.path === activePath}
          onClick={() => onOpen(tab.path)}
          onAuxClick={(event) => {
            if (event.button === 1) {
              event.preventDefault();
              onClose(tab.path);
            }
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onMenu(
              tab.path,
              Math.min(event.clientX, window.innerWidth - 230),
              Math.min(event.clientY, window.innerHeight - 190),
            );
          }}
          draggable
          onDragStart={(event: DragEvent<HTMLDivElement>) => {
            const snapshot = new Map<string, DOMRect>();
            for (const [path, element] of tabElementsRef.current) {
              snapshot.set(path, element.getBoundingClientRect());
            }
            flipSnapshotRef.current = snapshot;
            onDragTab(tab.path);
            event.dataTransfer.setData('text/plain', tab.path);
            event.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(event) => {
            if (!dragTab || dragTab === tab.path) return;
            event.preventDefault();
            event.stopPropagation();
            const rect = event.currentTarget.getBoundingClientRect();
            onDropTarget({
              path: tab.path,
              side: event.clientX < rect.left + rect.width / 2 ? 'before' : 'after',
            });
          }}
          onDragLeave={(event) => {
            if (event.currentTarget.contains(event.relatedTarget as Node)) return;
            onDropTarget(dropTarget?.path === tab.path ? null : dropTarget);
          }}
          onDrop={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!dragTab || dragTab === tab.path) {
              flipSnapshotRef.current = null;
              onDragTab(null);
              onDropTarget(null);
              return;
            }
            const rect = event.currentTarget.getBoundingClientRect();
            const side = event.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
            onReorder(dragTab, tab.path, side);
            onDragTab(null);
            onDropTarget(null);
          }}
          onDragEnd={() => {
            onDragTab(null);
            onDropTarget(null);
            window.setTimeout(() => {
              flipSnapshotRef.current = null;
            }, 0);
          }}
          title={tab.path}
          data-tab-path={tab.path}
        >
          <span className="tab-name">{tab.title}</span>
          {tab.dirty && <span className="tab-dirty" />}
          <button
            className="tab-close"
            onClick={(event) => {
              event.stopPropagation();
              onClose(tab.path);
            }}
            aria-label="Закрыть вкладку"
          >
            <XIcon width={12} height={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
