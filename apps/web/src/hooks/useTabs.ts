import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { writeTabs } from '../tabs';
import type { Tab } from '../types';

type Options = {
  currentId: string | null;
};

/**
 * Owns the open-tab strip: the list, the active path, drag state, persistence
 * and the FLIP animation bookkeeping. Closing tabs lives in the workspace
 * because it needs the live draft state.
 */
export function useTabs({ currentId }: Options) {
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [dragTab, setDragTab] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ path: string; side: 'before' | 'after' } | null>(
    null,
  );
  const tabsVaultRef = useRef<string | null>(null);
  const tabElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const flipSnapshotRef = useRef<Map<string, DOMRect> | null>(null);

  useEffect(() => {
    if (!currentId || tabsVaultRef.current !== currentId) return;
    writeTabs(
      currentId,
      tabs.map((tab) => tab.path),
      activePath,
    );
  }, [currentId, tabs, activePath]);

  const reorderTabs = useCallback(
    (from: string, to: string, side: 'before' | 'after' = 'before') => {
      setTabs((previous) => {
        const fromIndex = previous.findIndex((tab) => tab.path === from);
        if (fromIndex < 0) return previous;
        const next = [...previous];
        const [moved] = next.splice(fromIndex, 1);
        const targetIndex = next.findIndex((tab) => tab.path === to);
        if (targetIndex < 0) return previous;
        next.splice(targetIndex + (side === 'after' ? 1 : 0), 0, moved);
        return next;
      });
    },
    [],
  );

  useLayoutEffect(() => {
    const snapshot = flipSnapshotRef.current;
    flipSnapshotRef.current = null;
    if (!snapshot) return;

    for (const [path, element] of tabElementsRef.current) {
      const before = snapshot.get(path);
      if (!before) continue;
      const after = element.getBoundingClientRect();
      const delta = before.left - after.left;
      if (Math.abs(delta) < 1) continue;

      element.style.transition = 'none';
      element.style.transform = `translateX(${delta}px)`;
      void element.offsetWidth;

      requestAnimationFrame(() => {
        element.style.transition = 'transform 190ms cubic-bezier(0.2, 0.8, 0.2, 1)';
        element.style.transform = '';
        const cleanup = () => {
          element.style.transition = '';
          element.style.transform = '';
          element.removeEventListener('transitionend', cleanup);
        };
        element.addEventListener('transitionend', cleanup);
      });
    }
  }, [tabs]);

  return {
    tabs,
    setTabs,
    activePath,
    setActivePath,
    dragTab,
    setDragTab,
    dropTarget,
    setDropTarget,
    tabsVaultRef,
    tabElementsRef,
    flipSnapshotRef,
    reorderTabs,
  };
}
