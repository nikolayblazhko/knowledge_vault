import { useCallback, useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react';

export function useWorkspaceLayout() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    Math.min(420, Math.max(200, Number(localStorage.getItem('vault.sidebarWidth')) || 264)),
  );
  const [panelWidth, setPanelWidth] = useState(() =>
    Math.min(520, Math.max(240, Number(localStorage.getItem('vault.panelWidth')) || 300)),
  );
  const [panelOpen, setPanelOpen] = useState(() => {
    const stored = localStorage.getItem('vault.panelOpen');
    if (stored === null) return window.innerWidth > 900;
    return stored === '1';
  });

  useEffect(() => {
    localStorage.setItem('vault.panelOpen', panelOpen ? '1' : '0');
  }, [panelOpen]);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 700px)');
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setPanelOpen(false);
    };
    if (query.matches) setPanelOpen(false);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    localStorage.setItem('vault.sidebarWidth', String(sidebarWidth));
  }, [sidebarWidth]);

  useEffect(() => {
    localStorage.setItem('vault.panelWidth', String(panelWidth));
  }, [panelWidth]);

  const startResize = useCallback(
    (kind: 'sidebar' | 'panel') => (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = kind === 'sidebar' ? sidebarWidth : panelWidth;
      const min = kind === 'sidebar' ? 200 : 240;
      const max = Math.min(
        kind === 'sidebar' ? 420 : 520,
        window.innerWidth * (kind === 'sidebar' ? 0.4 : 0.5),
      );

      const onMove = (moveEvent: PointerEvent) => {
        const delta = moveEvent.clientX - startX;
        const next = kind === 'sidebar' ? startWidth + delta : startWidth - delta;
        const clamped = Math.max(min, Math.min(max, next));
        if (kind === 'sidebar') setSidebarWidth(clamped);
        else setPanelWidth(clamped);
      };

      const onUp = () => {
        document.body.classList.remove('resizing');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      document.body.classList.add('resizing');
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp, { once: true });
      window.addEventListener('pointercancel', onUp, { once: true });
    },
    [sidebarWidth, panelWidth],
  );

  return {
    mobileNavOpen,
    setMobileNavOpen,
    focusMode,
    setFocusMode,
    sidebarWidth,
    setSidebarWidth,
    panelWidth,
    setPanelWidth,
    panelOpen,
    setPanelOpen,
    startResize,
  };
}
