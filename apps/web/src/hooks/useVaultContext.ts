import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, describeError } from '../api';
import type { CollectionSummary } from '../components/KnowledgeHome';
import type { Route } from '../router';
import { collectDirs, filterTree, flattenNotes, hasAnyNote } from '../tree';
import type {
  ActivityCommit,
  AuthSession,
  HealthReport,
  PageSummary,
  RepoStatus,
  TreeNode,
  Vault,
  Workspace,
} from '../types';

const LAST_VAULT = 'vault.lastVault';
const LAST_WORKSPACE = 'vault.lastWorkspace';
const openDirsKey = (vaultId: string) => `vault.openDirs.${vaultId}`;

type Options = {
  session: AuthSession;
  route: Route;
  mainView: 'home' | 'all' | 'favorites' | 'search' | 'health' | 'activity' | 'note';
  setError: (message: string | null) => void;
  setAccessIssue: (issue: { title: string; message: string } | null) => void;
};

/**
 * Owns everything that describes "where we are": the organisations and vaults
 * of the session, the current vault, its tree and the vault-scoped views
 * (pages, health, activity). Loading a note stays in the workspace because it
 * is entangled with the tab strip.
 */
export function useVaultContext({ session, route, mainView, setError, setAccessIssue }: Options) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>(session.workspaces);
  const [workspaceId, setWorkspaceId] = useState(() => {
    const stored = localStorage.getItem(LAST_WORKSPACE);
    return (
      session.workspaces.find((workspace) => workspace.id === stored)?.id ??
      session.workspaces[0]?.id ??
      ''
    );
  });
  const [vaults, setVaults] = useState<Vault[]>([]);
  const [loadingVaults, setLoadingVaults] = useState(true);
  const [currentId, setCurrentId] = useState<string | null>(null);

  const [tree, setTree] = useState<TreeNode[]>([]);
  const [treeLoading, setTreeLoading] = useState(false);
  const [openDirs, setOpenDirs] = useState<Set<string>>(new Set());
  const [treeVaultId, setTreeVaultId] = useState<string | null>(null);
  const [revealedPath, setRevealedPath] = useState<string | null>(null);
  const [notesOnly, setNotesOnly] = useState(
    () => localStorage.getItem('vault.notesOnly') === '1',
  );

  const [pages, setPages] = useState<PageSummary[]>([]);
  const [pagesLoading, setPagesLoading] = useState(false);
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [activity, setActivity] = useState<ActivityCommit[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [status, setStatus] = useState<RepoStatus | null>(null);

  const revealTimerRef = useRef<number | null>(null);
  const vaultsWorkspaceRef = useRef<string | null>(null);
  const routeRef = useRef(route);
  routeRef.current = route;

  const routeWorkspaceSlug =
    route.kind === 'note' || route.kind === 'folder' || route.kind === 'org-admin'
      ? route.workspaceSlug
      : null;
  const routeWorkspace = useMemo(
    () =>
      routeWorkspaceSlug
        ? workspaces.find((workspace) => workspace.slug === routeWorkspaceSlug) ?? null
        : null,
    [workspaces, routeWorkspaceSlug],
  );
  const routeVaultId =
    route.kind === 'note' || route.kind === 'folder' ? route.vaultId : null;

  useEffect(() => {
    setWorkspaces(session.workspaces);
    setWorkspaceId((previous) => {
      const stored = localStorage.getItem(LAST_WORKSPACE);
      const preferred = session.workspaces.find((workspace) => workspace.id === stored)?.id;
      if (preferred) return preferred;
      return session.workspaces.some((workspace) => workspace.id === previous)
        ? previous
        : session.workspaces[0]?.id ?? '';
    });
  }, [session.workspaces]);

  useEffect(() => {
    if (!routeWorkspaceSlug) return;
    if (!routeWorkspace) {
      setAccessIssue({
        title: 'Нет доступа',
        message: 'Организация не найдена или у вас нет доступа к ней.',
      });
      return;
    }
    if (routeWorkspace.id !== workspaceId) {
      setAccessIssue(null);
      setWorkspaceId(routeWorkspace.id);
    }
  }, [routeWorkspaceSlug, routeWorkspace, workspaceId, setAccessIssue]);

  useEffect(() => {
    if (!routeVaultId || !routeWorkspace || workspaceId !== routeWorkspace.id) return;
    if (loadingVaults || vaultsWorkspaceRef.current !== workspaceId) return;
    if (!vaults.some((vault) => vault.id === routeVaultId)) {
      setAccessIssue({
        title: 'Нет доступа',
        message: 'Хранилище не найдено или у вас нет доступа к нему.',
      });
      return;
    }
    if (currentId !== routeVaultId) setCurrentId(routeVaultId);
  }, [
    routeVaultId,
    routeWorkspace,
    workspaceId,
    loadingVaults,
    vaults,
    currentId,
    setAccessIssue,
  ]);

  useEffect(() => {
    if (!workspaceId) {
      setVaults([]);
      vaultsWorkspaceRef.current = null;
      setLoadingVaults(false);
      return;
    }

    let cancelled = false;
    setLoadingVaults(true);
    vaultsWorkspaceRef.current = null;
    setVaults([]);
    setCurrentId(null);
    (async () => {
      try {
        const response = await api.vaults(workspaceId);
        if (cancelled) return;
        setVaults(response.vaults);
        vaultsWorkspaceRef.current = workspaceId;
        const stored = localStorage.getItem(LAST_VAULT);
        const targetRoute = routeRef.current;
        const deepVaultId =
          targetRoute.kind === 'note' || targetRoute.kind === 'folder'
            ? targetRoute.vaultId
            : null;
        const next =
          response.vaults.find((vault) => vault.id === deepVaultId) ??
          response.vaults.find((vault) => vault.id === stored) ??
          response.vaults[0];
        if (next) {
          localStorage.setItem(LAST_VAULT, next.id);
          setCurrentId(next.id);
        }
      } catch (err) {
        if (!cancelled) setError(describeError(err));
      } finally {
        if (!cancelled) setLoadingVaults(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceId, setError]);

  const currentVault = useMemo(
    () => vaults.find((vault) => vault.id === currentId) ?? vaults[0] ?? null,
    [vaults, currentId],
  );

  const refreshTree = useCallback(async (vaultId: string) => {
    const response = await api.tree(vaultId);
    setTree(response.tree);
    setOpenDirs((previous) => {
      const existing = new Set(collectDirs(response.tree));
      const next = new Set(previous);
      // Preserve the user's expand/collapse choices; only drop folders that
      // disappeared after a move or delete.
      for (const dir of next) {
        if (!existing.has(dir)) next.delete(dir);
      }
      return next;
    });
    return response.tree;
  }, []);

  const loadPages = useCallback(
    async (vaultId: string) => {
      setPagesLoading(true);
      try {
        const response = await api.pages(vaultId);
        setPages(response.pages);
      } catch (err) {
        setPages([]);
        setError(describeError(err));
      } finally {
        setPagesLoading(false);
      }
    },
    [setError],
  );

  const loadHealth = useCallback(
    async (vaultId: string) => {
      setHealthLoading(true);
      try {
        setHealth(await api.health(vaultId));
      } catch (err) {
        setHealth(null);
        setError(describeError(err));
      } finally {
        setHealthLoading(false);
      }
    },
    [setError],
  );

  const loadActivity = useCallback(
    async (vaultId: string) => {
      setActivityLoading(true);
      try {
        const response = await api.activity(vaultId);
        setActivity(response.commits);
      } catch (err) {
        setActivity([]);
        setError(describeError(err));
      } finally {
        setActivityLoading(false);
      }
    },
    [setError],
  );

  useEffect(() => {
    if (!currentId) {
      setPages([]);
      return;
    }
    void loadPages(currentId);
  }, [currentId, mainView, loadPages]);

  useEffect(() => {
    if (!currentId) return;
    if (mainView === 'health') void loadHealth(currentId);
    if (mainView === 'activity') void loadActivity(currentId);
  }, [currentId, mainView, loadHealth, loadActivity]);

  useEffect(() => {
    localStorage.setItem('vault.notesOnly', notesOnly ? '1' : '0');
  }, [notesOnly]);

  useEffect(() => {
    if (!currentId || treeVaultId !== currentId) return;
    try {
      localStorage.setItem(openDirsKey(currentId), JSON.stringify([...openDirs]));
    } catch {
      // Storage can be full or disabled; the tree still works for this session.
    }
  }, [currentId, openDirs, treeVaultId]);

  const toggleDir = useCallback((path: string) => {
    setOpenDirs((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const revealInTree = useCallback((path: string) => {
    setOpenDirs((previous) => {
      const next = new Set(previous);
      const parts = path.split('/');
      for (let index = 1; index <= parts.length; index += 1) {
        next.add(parts.slice(0, index).join('/'));
      }
      return next;
    });
    setRevealedPath(path);
    if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current);
    revealTimerRef.current = window.setTimeout(() => {
      setRevealedPath(null);
      revealTimerRef.current = null;
    }, 2200);
  }, []);

  const toggleNotesOnly = useCallback(() => {
    setNotesOnly((current) => {
      const next = !current;
      if (currentId) {
        void api
          .saveVaultSettings(currentId, { settings: { notesOnlyDefault: next } })
          .catch(() => undefined);
      }
      return next;
    });
  }, [currentId]);

  const collections = useMemo<CollectionSummary[]>(() => {
    const countNotes = (node: TreeNode): number => {
      if (node.type === 'md') return 1;
      return (node.children ?? []).reduce((sum, child) => sum + countNotes(child), 0);
    };
    return tree
      .filter((node) => node.type === 'dir')
      .map((node) => ({
        path: node.path,
        name: node.name,
        count: countNotes(node),
      }));
  }, [tree]);

  const hasNotes = useMemo(() => hasAnyNote(tree), [tree]);
  const visibleTree = useMemo(() => filterTree(tree, notesOnly), [tree, notesOnly]);
  const searchNotes = useMemo(
    () => flattenNotes(tree).map((node) => ({ path: node.path, name: node.name })),
    [tree],
  );

  const wikiTargets = useMemo(() => {
    const targets = new Set<string>();
    for (const node of flattenNotes(tree)) {
      targets.add(node.title || node.name);
      targets.add(node.path.replace(/\.md$/i, ''));
    }
    return [...targets].sort((a, b) => a.localeCompare(b, 'ru'));
  }, [tree]);

  return {
    workspaces,
    setWorkspaces,
    workspaceId,
    setWorkspaceId,
    vaults,
    setVaults,
    loadingVaults,
    currentId,
    setCurrentId,
    currentVault,
    tree,
    setTree,
    treeLoading,
    setTreeLoading,
    treeVaultId,
    setTreeVaultId,
    openDirs,
    setOpenDirs,
    revealedPath,
    notesOnly,
    setNotesOnly,
    pages,
    setPages,
    pagesLoading,
    health,
    setHealth,
    healthLoading,
    activity,
    setActivity,
    activityLoading,
    status,
    setStatus,
    routeWorkspaceSlug,
    routeWorkspace,
    routeVaultId,
    refreshTree,
    loadPages,
    loadHealth,
    loadActivity,
    toggleDir,
    toggleNotesOnly,
    revealInTree,
    collections,
    hasNotes,
    visibleTree,
    searchNotes,
    wikiTargets,
  };
}

export type VaultContext = ReturnType<typeof useVaultContext>;
