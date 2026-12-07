import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { api, ApiError, describeError } from '../api';
import {
  AlertIcon,
  BranchIcon,
  ClockIcon,
  GearIcon,
  HealthIcon,
  HistoryIcon,
  HomeIcon,
  IconSpinner,
  LogOutIcon,
  MenuIcon,
  PagesIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  StarIcon,
  XIcon,
} from '../icons';
import type {
  ActivityCommit,
  AuthSession,
  HealthReport,
  Note,
  PageSummary,
  RepoStatus,
  Tab,
  TreeNode,
  UserSettings,
  Vault,
  Workspace,
} from '../types';
import {
  collectDirs,
  filterTree,
  firstNotePath,
  flattenNotes,
  hasAnyNote,
  pathExists,
  resolveNoteTarget,
} from '../tree';
import { initials, pluralNotes, pluralRu, relativeFilePath } from '../utils';
import { TERMS } from '../i18n';
import { useWorkspaceLayout } from '../hooks/useWorkspaceLayout';
import { clearDraft, readDraft, writeDraft, type StoredDraft } from '../drafts';
import { readTabs, writeTabs } from '../tabs';
import { ConnectDialog } from './ConnectDialog';
import { CreateWorkspaceDialog } from './CreateWorkspaceDialog';
import { WorkspaceMembersDialog } from './WorkspaceMembersDialog';
import { KnowledgeHome, type CollectionSummary } from './KnowledgeHome';
import { AllPagesPage } from './AllPagesPage';
import { HealthPage } from './HealthPage';
import { ActivityPage } from './ActivityPage';
import { SearchPage } from './SearchPage';
import { FavoritesPage } from './FavoritesPage';
import { useFavorites } from '../hooks/useFavorites';
import type { ViewMode } from './NoteView';
import { NoteArea } from './NoteArea';
import { WorkspaceEmpty } from './WorkspaceEmpty';
import { OrganizationsDialog } from './OrganizationsDialog';
import { WorkspaceTopbar } from './WorkspaceTopbar';
import { TabsBar } from './TabsBar';
import { WorkspaceStatusBar } from './WorkspaceStatusBar';
import { WorkspaceOverlays } from './WorkspaceOverlays';
import { WorkspaceTeamDialogs } from './WorkspaceTeamDialogs';
import { SystemAdminDialog } from './SystemAdminDialog';
import { AdminTabsBar, type AdminTab } from './AdminTabsBar';
import { WorkspaceEditDialogs } from './WorkspaceEditDialogs';
import { FolderTocPage } from './FolderTocPage';
import { ContextSwitcher } from './ContextSwitcher';
import { SearchBox } from './SearchBox';
import { Sidebar } from './Sidebar';
import { HOME, encodePath, routeKey, type Route } from '../router';

const LAST_VAULT = 'vault.lastVault';
const LAST_WORKSPACE = 'vault.lastWorkspace';
const lastNoteKey = (vaultId: string) => `vault.lastNote.${vaultId}`;
const openDirsKey = (vaultId: string) => `vault.openDirs.${vaultId}`;

function readOpenDirs(vaultId: string, tree: TreeNode[]): Set<string> | null {
  const raw = localStorage.getItem(openDirsKey(vaultId));
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const existing = new Set(collectDirs(tree));
    return new Set(
      parsed.filter((value): value is string => typeof value === 'string' && existing.has(value)),
    );
  } catch {
    return null;
  }
}

const SYNC_LABELS: Record<string, string> = {
  ok: 'Синхронизировано',
  unpushed: 'Есть локальные коммиты',
  conflict: 'Конфликт слияния',
  error: 'Ошибка синхронизации',
  pending: 'Отправляю изменения…',
  cloning: 'Клонирование',
};

type Busy = 'note' | 'save' | 'sync' | null;

type CreateDialog = {
  kind: 'note' | 'folder';
  dir: string;
  initialTitle?: string;
};

function dirOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index >= 0 ? path.slice(0, index) : '';
}

function baseOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index >= 0 ? path.slice(index + 1) : path;
}

function relocatePath(path: string, from: string, to: string): string {
  if (path === from) return to;
  if (path.startsWith(`${from}/`)) return `${to}${path.slice(from.length)}`;
  return path;
}

function findTreeNode(nodes: TreeNode[], path: string): TreeNode | null {
  for (const node of nodes) {
    if (node.path === path) return node;
    if (node.children) {
      const found = findTreeNode(node.children, path);
      if (found) return found;
    }
  }
  return null;
}

export function Workspace({
  session,
  route,
  navigate,
  onLogout,
}: {
  session: AuthSession;
  route: Route;
  navigate: (route: Route, options?: { replace?: boolean }) => void;
  onLogout: () => void | Promise<void>;
}) {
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
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);
  const [membersWorkspace, setMembersWorkspace] = useState<Workspace | null>(null);
  const [organizationsOpen, setOrganizationsOpen] = useState(false);
  const [systemAdminOpen, setSystemAdminOpen] = useState(false);
  const [adminTabs, setAdminTabs] = useState<AdminTab[]>([]);
  const [folderTocPath, setFolderTocPath] = useState<string | null>(null);
  const [activeAdminId, setActiveAdminId] = useState<string | null>(null);
  const [copySource, setCopySource] = useState<{
    vaultId: string;
    path: string;
    title: string;
    kind: 'note' | 'folder';
  } | null>(null);

  const [tree, setTree] = useState<TreeNode[]>([]);
  const [treeLoading, setTreeLoading] = useState(false);
  const [openDirs, setOpenDirs] = useState<Set<string>>(new Set());
  const [treeVaultId, setTreeVaultId] = useState<string | null>(null);
  const [notesOnly, setNotesOnly] = useState(
    () => localStorage.getItem('vault.notesOnly') === '1',
  );

  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [selectedDir, setSelectedDir] = useState('');
  const [dragTab, setDragTab] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ path: string; side: 'before' | 'after' } | null>(
    null,
  );
  const tabsVaultRef = useRef<string | null>(null);
  const tabElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const flipSnapshotRef = useRef<Map<string, DOMRect> | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [mode, setMode] = useState<'reading' | 'live' | 'source'>('reading');
  const [draft, setDraft] = useState('');
  const [dirty, setDirty] = useState(false);
  const [recoveredDraft, setRecoveredDraft] = useState<StoredDraft | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [draftSaving, setDraftSaving] = useState(false);
  const [closeRequest, setCloseRequest] = useState<string | null>(null);
  const [revealedPath, setRevealedPath] = useState<string | null>(null);
  const [jumpLine, setJumpLine] = useState<number | null>(null);
  const {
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
  } = useWorkspaceLayout();
  const { favorites, toggleFavorite } = useFavorites(currentId);
  const revealTimerRef = useRef<number | null>(null);
  const [revertOpen, setRevertOpen] = useState(false);
  const [conflict, setConflict] = useState<Note | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitPath, setSplitPath] = useState<string | null>(null);
  const [splitNote, setSplitNote] = useState<Note | null>(null);
  const [splitDraft, setSplitDraft] = useState('');
  const [splitDirty, setSplitDirty] = useState(false);
  const [splitSaving, setSplitSaving] = useState(false);
  const [splitConflict, setSplitConflict] = useState<Note | null>(null);
  const [splitMode, setSplitMode] = useState<ViewMode>('reading');
  const [splitLastSavedAt, setSplitLastSavedAt] = useState<string | null>(null);
  const [splitDraftSavedAt, setSplitDraftSavedAt] = useState<number | null>(null);
  const [splitRecoveredDraft, setSplitRecoveredDraft] = useState<StoredDraft | null>(null);
  const [splitCloseOpen, setSplitCloseOpen] = useState(false);
  const [status, setStatus] = useState<RepoStatus | null>(null);

  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyPath, setHistoryPath] = useState<string | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [createDialog, setCreateDialog] = useState<CreateDialog | null>(null);
  const [mainView, setMainView] = useState<
    'home' | 'all' | 'favorites' | 'search' | 'health' | 'activity' | 'note'
  >('home');
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [pagesLoading, setPagesLoading] = useState(false);
  const [pageFolder, setPageFolder] = useState('');
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [activity, setActivity] = useState<ActivityCommit[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [accessIssue, setAccessIssue] = useState<{ title: string; message: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const routeRef = useRef(route);
  routeRef.current = route;
  const loadingNotePathRef = useRef<string | null>(null);
  const failedRouteKeyRef = useRef<string | null>(null);

  const vaultsWorkspaceRef = useRef<string | null>(null);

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
  const routeVaultId = route.kind === 'note' || route.kind === 'folder' ? route.vaultId : null;

  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [moveRequest, setMoveRequest] = useState<{ from: string; to: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [vaultSettingsOpen, setVaultSettingsOpen] = useState(false);

  const [userSettings, setUserSettings] = useState<UserSettings | null>(null);
  const [displayName, setDisplayName] = useState(session.user.name);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    let cancelled = false;
    api
      .settings()
      .then((response) => {
        if (cancelled) return;
        setUserSettings(response.settings);
        setMode(response.settings.editor.defaultMode);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const themeSetting = userSettings?.appearance.theme;

  useEffect(() => {
    if (!themeSetting) return;
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      document.documentElement.dataset.theme =
        themeSetting === 'system' ? (media.matches ? 'light' : 'dark') : themeSetting;
    };

    apply();
    if (themeSetting !== 'system') return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [themeSetting]);

  const toggleTheme = useCallback(() => {
    const root = document.documentElement;
    const current = root.dataset.theme === 'light' ? 'light' : 'dark';
    const next = current === 'dark' ? 'light' : 'dark';

    root.dataset.theme = next;
    setUserSettings((settings) =>
      settings ? { ...settings, appearance: { ...settings.appearance, theme: next } } : settings,
    );

    api
      .saveSettings({ appearance: { theme: next } })
      .then((response) => setUserSettings(response.settings))
      .catch(() => {
        root.dataset.theme = current;
        setUserSettings((settings) =>
          settings
            ? { ...settings, appearance: { ...settings.appearance, theme: current } }
            : settings,
        );
        setToast('Не удалось переключить тему');
      });
  }, []);

  useEffect(() => {
    if (!userSettings) return;
    const root = document.documentElement;
    root.dataset.accent = userSettings.appearance.accent;
    root.dataset.density = userSettings.appearance.density;
    root.dataset.font = userSettings.appearance.fontFamily;
    root.dataset.lineHeight = userSettings.appearance.lineHeight;
    root.style.setProperty('--editor-font-size', `${userSettings.appearance.editorFont}px`);
    root.style.setProperty('--content-width', `${userSettings.appearance.contentWidth}px`);
  }, [userSettings]);

  const loadNote = useCallback(async (vaultId: string, notePath: string) => {
    setBusy('note');
    try {
      const response = await api.note(vaultId, notePath);
      setNote(response.note);
      setDraft(response.note.content);
      setDirty(false);
      setConflict(null);
      setSaveError(null);
      setLastSavedAt(response.note.updatedAt);
      setDraftSavedAt(null);
      setActivePath(notePath);

      const storedDraft = readDraft(vaultId, notePath);
      if (storedDraft && storedDraft.content !== response.note.content) {
        setRecoveredDraft(storedDraft);
      } else {
        setRecoveredDraft(null);
        if (storedDraft) clearDraft(vaultId, notePath);
      }
      const tabTitle = baseOf(notePath).replace(/\.md$/i, '');
      setTabs((previous) =>
        previous.some((tab) => tab.path === notePath)
          ? previous.map((tab) =>
              tab.path === notePath ? { ...tab, title: tabTitle, dirty: false } : tab,
            )
          : [...previous, { path: notePath, title: tabTitle }],
      );
      localStorage.setItem(lastNoteKey(vaultId), notePath);
      setError(null);
      return true;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
        setNote(null);
        setActivePath(null);
        setDraft('');
        setDirty(false);
        setMainView('home');
        setAccessIssue(
          err.status === 403
            ? {
                title: 'Нет доступа',
                message: 'У вас нет прав на просмотр этой страницы в данном хранилище.',
              }
            : {
                title: 'Страница не найдена',
                message: 'Такой страницы нет — возможно, её переименовали или удалили.',
              },
        );
        return false;
      }
      setError(describeError(err));
      return false;
    } finally {
      setBusy(null);
    }
  }, []);

  const loadSplit = useCallback(async (vaultId: string, notePath: string) => {
    try {
      const response = await api.note(vaultId, notePath);
      setSplitNote(response.note);
      setSplitDraft(response.note.content);
      setSplitDirty(false);
      setSplitConflict(null);
      setSplitLastSavedAt(response.note.updatedAt);
      setSplitDraftSavedAt(null);
      setSplitPath(notePath);

      const storedDraft = readDraft(vaultId, notePath);
      if (storedDraft && storedDraft.content !== response.note.content) {
        setSplitRecoveredDraft(storedDraft);
      } else {
        setSplitRecoveredDraft(null);
        if (storedDraft) clearDraft(vaultId, notePath);
      }
    } catch (err) {
      setError(describeError(err));
    }
  }, []);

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
  }, [routeWorkspaceSlug, routeWorkspace, workspaceId]);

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
  }, [routeVaultId, routeWorkspace, workspaceId, loadingVaults, vaults, currentId]);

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
  }, [workspaceId]);

  useEffect(() => {
    if (!currentId) {
      setTree([]);
      setNote(null);
      setTabs([]);
      setActivePath(null);
      setStatus(null);
      tabsVaultRef.current = null;
      return;
    }

    let cancelled = false;
    setTreeVaultId(null);
    setMainView('home');
    setPageFolder('');
    setTreeLoading(true);
    setTabs([]);
    setNote(null);
    setActivePath(null);
    setDraft('');
    setDirty(false);
    setConflict(null);

    (async () => {
      try {
        const [treeResponse, info, vaultSettings] = await Promise.all([
          api.tree(currentId),
          api.vault(currentId),
          api.vaultSettings(currentId).catch(() => null),
        ]);
        if (cancelled) return;

        setTree(treeResponse.tree);
        setOpenDirs(
          readOpenDirs(currentId, treeResponse.tree) ??
            new Set(collectDirs(treeResponse.tree)),
        );
        setTreeVaultId(currentId);
        setStatus(info.status);
        if (vaultSettings) {
          setNotesOnly(vaultSettings.settings.notesOnlyDefault);
        }
        setVaults((previous) =>
          previous.map((vault) => (vault.id === currentId ? info.vault : vault)),
        );

        const targetRoute = routeRef.current;
        if (
          (targetRoute.kind === 'note' || targetRoute.kind === 'folder') &&
          targetRoute.vaultId === currentId
        ) {
          // A deep link wins over restored tabs and the last opened note.
          tabsVaultRef.current = currentId;
          setMainView('home');
          return;
        }

        const savedTabs = readTabs(currentId);
        const validTabs =
          savedTabs?.tabs.filter((path) => pathExists(treeResponse.tree, path)) ?? [];

        if (savedTabs && savedTabs.tabs.length === 0) {
          tabsVaultRef.current = currentId;
          setNote(null);
          setDraft('');
          setActivePath(null);
          setDirty(false);
          setMainView('home');
          return;
        }

        if (savedTabs && validTabs.length > 0) {
          const restored = validTabs.map((path) => ({
            path,
            title: baseOf(path).replace(/\.md$/i, ''),
          }));
          setTabs(restored);
          tabsVaultRef.current = currentId;
          const active =
            savedTabs.active && validTabs.includes(savedTabs.active)
              ? savedTabs.active
              : validTabs[0];
          await loadNote(currentId, active);
          setMainView('note');
          if (routeRef.current.kind === 'home') {
            const workspace = workspaces.find((item) => item.id === workspaceId);
            if (workspace) {
              navigate(
                { kind: 'note', workspaceSlug: workspace.slug, vaultId: currentId, path: active },
                { replace: true },
              );
            }
          }
          return;
        }

        const stored = localStorage.getItem(lastNoteKey(currentId));
        const candidate =
          stored && pathExists(treeResponse.tree, stored) ? stored : null;

        tabsVaultRef.current = currentId;
        if (candidate) {
          await loadNote(currentId, candidate);
          setMainView('note');
          if (routeRef.current.kind === 'home') {
            const workspace = workspaces.find((item) => item.id === workspaceId);
            if (workspace) {
              navigate(
                { kind: 'note', workspaceSlug: workspace.slug, vaultId: currentId, path: candidate },
                { replace: true },
              );
            }
          }
        } else {
          setMainView('home');
        }
      } catch (err) {
        if (!cancelled) setError(describeError(err));
      } finally {
        if (!cancelled) setTreeLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [currentId, loadNote]);

  const currentVault = useMemo(
    () => vaults.find((vault) => vault.id === currentId) ?? vaults[0] ?? null,
    [vaults, currentId],
  );

  const loadPages = useCallback(async (vaultId: string) => {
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
  }, []);

  const loadHealth = useCallback(async (vaultId: string) => {
    setHealthLoading(true);
    try {
      setHealth(await api.health(vaultId));
    } catch (err) {
      setHealth(null);
      setError(describeError(err));
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const loadActivity = useCallback(async (vaultId: string) => {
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
  }, []);

  useEffect(() => {
    if (!currentId) {
      setPages([]);
      return;
    }
    void loadPages(currentId);
  }, [currentId, mainView, loadPages]);

  const disableMoveConfirm = useCallback(() => {
    setUserSettings((current) =>
      current ? { ...current, editor: { ...current.editor, confirmMove: false } } : current,
    );
    void api.saveSettings({ editor: { confirmMove: false } }).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!currentId) return;
    if (mainView === 'health') void loadHealth(currentId);
    if (mainView === 'activity') void loadActivity(currentId);
  }, [currentId, mainView, loadHealth, loadActivity]);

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

  const pageOrder = useMemo(
    () => [...pages].sort((left, right) => left.path.localeCompare(right.path, 'ru')),
    [pages],
  );
  const activePageIndex = pageOrder.findIndex((page) => page.path === note?.path);
  const previousPage =
    activePageIndex > 0
      ? { path: pageOrder[activePageIndex - 1].path, title: pageOrder[activePageIndex - 1].title }
      : null;
  const nextPage =
    activePageIndex >= 0 && activePageIndex < pageOrder.length - 1
      ? { path: pageOrder[activePageIndex + 1].path, title: pageOrder[activePageIndex + 1].title }
      : null;

  const favoritePages = useMemo(
    () => pages.filter((page) => favorites.includes(page.path)),
    [pages, favorites],
  );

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

  useEffect(() => {
    if (!currentId || tabsVaultRef.current !== currentId) return;
    writeTabs(currentId, tabs.map((tab) => tab.path), activePath);
  }, [currentId, tabs, activePath]);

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

  const pendingSync = currentVault?.syncState === 'pending';

  useEffect(() => {
    if (!currentId || !pendingSync) return;
    let cancelled = false;
    let attempts = 0;

    const timer = window.setInterval(async () => {
      attempts += 1;
      try {
        const info = await api.vault(currentId);
        if (cancelled) return;
        setVaults((previous) =>
          previous.map((vault) => (vault.id === currentId ? info.vault : vault)),
        );
        setStatus(info.status);
        if (info.vault.syncState !== 'pending' || attempts > 20) {
          window.clearInterval(timer);
        }
      } catch {
        window.clearInterval(timer);
      }
    }, 1500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [currentId, pendingSync]);

  const words = useMemo(() => {
    const text = (draft || note?.body || '').trim();
    return text ? text.split(/\s+/).length : 0;
  }, [draft, note]);

  const flushDraft = useCallback(() => {
    if (!currentId || !activePath || !note || !dirty) return;
    const savedAt = Date.now();
    if (writeDraft(currentId, activePath, {
      content: draft,
      savedAt,
      baseSha: note.blobSha,
    })) {
      setDraftSavedAt(savedAt);
    }
  }, [currentId, activePath, note, draft, dirty]);

  const openFolderToc = useCallback((path: string) => {
    setFolderTocPath(path);
    setSystemAdminOpen(false);
    setMembersWorkspace(null);
    setActiveAdminId(null);
    setMobileNavOpen(false);
  }, []);

  const openSystemAdmin = useCallback(() => {
    const tab: AdminTab = {
      id: 'system',
      title: 'Администрирование системы',
      kind: 'system',
    };
    setAdminTabs((previous) =>
      previous.some((item) => item.id === tab.id) ? previous : [...previous, tab],
    );
    setActiveAdminId(tab.id);
    setSystemAdminOpen(true);
    setMembersWorkspace(null);
  }, []);

  const openOrganizationAdmin = useCallback((workspace: Workspace) => {
    const tab: AdminTab = {
      id: `org:${workspace.id}`,
      title: `Администрирование · ${workspace.name}`,
      kind: 'organization',
      workspaceId: workspace.id,
    };
    setAdminTabs((previous) =>
      previous.some((item) => item.id === tab.id) ? previous : [...previous, tab],
    );
    setActiveAdminId(tab.id);
    setSystemAdminOpen(false);
    setMembersWorkspace(workspace);
  }, []);

  const goHome = useCallback(() => {
    setMainView('home');
    setPageFolder('');
    setFolderTocPath(null);
    setSystemAdminOpen(false);
    setMembersWorkspace(null);
    setActiveAdminId(null);
    navigate(HOME);
  }, [navigate]);

  const openSearchPage = useCallback(() => {
    setFolderTocPath(null);
    setSystemAdminOpen(false);
    setMembersWorkspace(null);
    setActiveAdminId(null);
    setMainView('search');
    navigate({ kind: 'search', query: searchQuery });
  }, [navigate, searchQuery]);

  const showOrganizationAdmin = useCallback(
    (workspace: Workspace) => {
      openOrganizationAdmin(workspace);
      navigate({ kind: 'org-admin', workspaceSlug: workspace.slug });
    },
    [openOrganizationAdmin, navigate],
  );

  const showSystemAdmin = useCallback(() => {
    openSystemAdmin();
    navigate({ kind: 'system-admin' });
  }, [openSystemAdmin, navigate]);

  const showFolderToc = useCallback(
    (path: string) => {
      openFolderToc(path);
      setMainView('home');
      const workspace = workspaces.find((item) => item.id === workspaceId);
      if (workspace && currentId) {
        navigate({
          kind: 'folder',
          workspaceSlug: workspace.slug,
          vaultId: currentId,
          path,
        });
      }
    },
    [openFolderToc, navigate, workspaces, workspaceId, currentId],
  );

  const activateAdminTab = useCallback(
    (tab: AdminTab) => {
      setActiveAdminId(tab.id);
      if (tab.kind === 'system') {
        setSystemAdminOpen(true);
        setMembersWorkspace(null);
        navigate({ kind: 'system-admin' });
        return;
      }
      const workspace = workspaces.find((item) => item.id === tab.workspaceId) ?? null;
      setSystemAdminOpen(false);
      setMembersWorkspace(workspace);
      if (workspace) navigate({ kind: 'org-admin', workspaceSlug: workspace.slug });
    },
    [workspaces, navigate],
  );

  const closeAdminTab = useCallback(
    (tab: AdminTab) => {
      const remaining = adminTabs.filter((item) => item.id !== tab.id);
      setAdminTabs(remaining);
      if (activeAdminId !== tab.id) return;
      const fallback = remaining[remaining.length - 1] ?? null;
      setActiveAdminId(fallback?.id ?? null);
      if (!fallback) {
        setSystemAdminOpen(false);
        setMembersWorkspace(null);
        navigate(HOME);
        return;
      }
      if (fallback.kind === 'system') {
        setSystemAdminOpen(true);
        setMembersWorkspace(null);
        navigate({ kind: 'system-admin' });
        return;
      }
      const fallbackWorkspace =
        workspaces.find((workspace) => workspace.id === fallback.workspaceId) ?? null;
      setSystemAdminOpen(false);
      setMembersWorkspace(fallbackWorkspace);
      if (fallbackWorkspace) {
        navigate({ kind: 'org-admin', workspaceSlug: fallbackWorkspace.slug });
      } else {
        navigate(HOME);
      }
    },
    [adminTabs, activeAdminId, workspaces, navigate],
  );

  const openNote = useCallback(
    (notePath: string, line?: number) => {
      if (!currentId) return;
      setSystemAdminOpen(false);
      setMembersWorkspace(null);
      setActiveAdminId(null);
      setFolderTocPath(null);
      if (!/\.md$/i.test(notePath)) {
        window.open(
          `/api/vaults/${currentId}/raw?path=${encodeURIComponent(notePath)}`,
          '_blank',
          'noopener',
        );
        return;
      }
      const workspace = workspaces.find((item) => item.id === workspaceId);
      if (workspace) {
        navigate({
          kind: 'note',
          workspaceSlug: workspace.slug,
          vaultId: currentId,
          path: notePath,
        });
      }
      // Keep the live draft when returning from the knowledge views to the
      // note that is already open. Reload it only when it is a different note.
      if (note && notePath === note.path) {
        setMainView('note');
        if (line) {
          setMode('live');
          setJumpLine(line);
        }
        return;
      }
      if (dirty && note && notePath !== note.path) {
        flushDraft();
      }
      setMainView('note');
      setJumpLine(line ?? null);
      if (line) setMode('live');
      void loadNote(currentId, notePath);
    },
    [currentId, dirty, note, flushDraft, loadNote, navigate, workspaceId, workspaces],
  );

  const openSearchResult = useCallback(
    (targetVaultId: string, notePath: string) => {
      const vaultId = targetVaultId || currentId;
      if (!vaultId) return;
      setSystemAdminOpen(false);
      setMembersWorkspace(null);
      setActiveAdminId(null);
      setFolderTocPath(null);

      const workspace = workspaces.find((item) => item.id === workspaceId);
      if (workspace) {
        navigate({
          kind: 'note',
          workspaceSlug: workspace.slug,
          vaultId,
          path: notePath,
        });
      }

      if (!/\.md$/i.test(notePath)) {
        window.open(
          `/api/vaults/${vaultId}/raw?path=${encodeURIComponent(notePath)}`,
          '_blank',
          'noopener',
        );
        return;
      }

      if (vaultId !== currentId) {
        flushDraft();
        localStorage.setItem(LAST_VAULT, vaultId);
        setCurrentId(vaultId);
      }

      setMainView('note');
      setJumpLine(null);
      if (vaultId === currentId && note?.path === notePath) return;
      if (dirty && note && notePath !== note.path) flushDraft();
      void loadNote(vaultId, notePath);
    },
    [
      currentId,
      dirty,
      flushDraft,
      loadNote,
      navigate,
      note,
      workspaceId,
      workspaces,
    ],
  );

  // Apply the URL to the workspace state. Every branch is idempotent: it only
  // touches state when the desired view differs from the current one.
  useEffect(() => {
    if (route.kind === 'home') {
      setAccessIssue(null);
      setFolderTocPath(null);
      setSystemAdminOpen(false);
      setMembersWorkspace(null);
      setActiveAdminId(null);
      setMainView('home');
      return;
    }

    if (route.kind === 'system-admin') {
      if (!session.user.isSystemAdmin) {
        setAccessIssue({
          title: 'Нет доступа',
          message: 'Раздел доступен только администратору Vault.',
        });
        return;
      }
      setAccessIssue(null);
      setFolderTocPath(null);
      setMembersWorkspace(null);
      openSystemAdmin();
      return;
    }

    if (route.kind === 'search') {
      setAccessIssue(null);
      setFolderTocPath(null);
      setSystemAdminOpen(false);
      setMembersWorkspace(null);
      setActiveAdminId(null);
      setSearchQuery(route.query);
      setMainView('search');
      return;
    }

    if (route.kind === 'org-admin') {
      if (!routeWorkspace || workspaceId !== routeWorkspace.id) return;
      if (routeWorkspace.role !== 'owner' && routeWorkspace.role !== 'admin') {
        setAccessIssue({
          title: 'Нет доступа',
          message: 'Управление организацией доступно только её администраторам.',
        });
        return;
      }
      setAccessIssue(null);
      setFolderTocPath(null);
      openOrganizationAdmin(routeWorkspace);
      return;
    }

    if (route.kind !== 'note' && route.kind !== 'folder') return;
    if (!routeWorkspace || workspaceId !== routeWorkspace.id) return;
    if (currentId !== route.vaultId) return;
    if (treeVaultId !== currentId) return;

    const key = routeKey(route);
    if (failedRouteKeyRef.current && failedRouteKeyRef.current !== key) {
      failedRouteKeyRef.current = null;
    }
    if (failedRouteKeyRef.current === key) return;

    if (route.kind === 'folder') {
      setAccessIssue(null);
      if (folderTocPath !== route.path) openFolderToc(route.path);
      return;
    }

    setAccessIssue(null);
    setFolderTocPath(null);
    setMainView('note');
    if (note?.path === route.path) {
      if (activePath !== route.path) setActivePath(route.path);
      return;
    }
    if (loadingNotePathRef.current === key) return;
    loadingNotePathRef.current = key;
    void loadNote(currentId, route.path).then((ok) => {
      if (!ok) failedRouteKeyRef.current = key;
      if (loadingNotePathRef.current === key) loadingNotePathRef.current = null;
    });
  }, [
    route,
    routeWorkspace,
    workspaceId,
    currentId,
    treeVaultId,
    note,
    activePath,
    folderTocPath,
    loadNote,
    openFolderToc,
    openSystemAdmin,
    openOrganizationAdmin,
    session.user.isSystemAdmin,
  ]);

  const openInSplit = useCallback(
    (notePath: string) => {
      if (!currentId) return;
      if (!/\.md$/i.test(notePath)) return;
      if (notePath === activePath) {
        setToast('Эта заметка уже открыта в основной панели');
        return;
      }
      setSplitOpen(true);
      setPanelOpen(false);
      setSplitMode(userSettings?.editor.defaultMode ?? 'reading');
      void loadSplit(currentId, notePath);
    },
    [currentId, loadSplit, userSettings, activePath],
  );

  useEffect(() => {
    if (activePath) setSelectedDir(dirOf(activePath));
    else setSelectedDir('');
  }, [activePath]);

  useEffect(() => {
    if (!currentId) return;
    setSplitOpen(false);
    setSplitPath(null);
    setSplitNote(null);
    setSplitDraft('');
    setSplitDirty(false);
    setSplitConflict(null);
    setSplitRecoveredDraft(null);
  }, [currentId]);

  useEffect(() => {
    if (!currentId || !activePath || !note || !dirty) {
      setDraftSaving(false);
      return;
    }
    setDraftSaving(true);
    const timer = window.setTimeout(() => {
      const savedAt = Date.now();
      if (writeDraft(currentId, activePath, {
        content: draft,
        savedAt,
        baseSha: note.blobSha,
      })) {
        setDraftSavedAt(savedAt);
      }
      setDraftSaving(false);
    }, 1200);
    return () => {
      window.clearTimeout(timer);
      setDraftSaving(false);
    };
  }, [currentId, activePath, note, draft, dirty]);

  useEffect(() => {
    if (!currentId || !splitPath || !splitNote || !splitDirty) return;
    const timer = window.setTimeout(() => {
      const savedAt = Date.now();
      if (writeDraft(currentId, splitPath, {
        content: splitDraft,
        savedAt,
        baseSha: splitNote.blobSha,
      })) {
        setSplitDraftSavedAt(savedAt);
      }
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [currentId, splitPath, splitNote, splitDraft, splitDirty]);

  useEffect(() => {
    if (!dirty && !splitDirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      if (dirty) flushDraft();
      if (currentId && splitPath && splitNote && splitDirty) {
        writeDraft(currentId, splitPath, {
          content: splitDraft,
          savedAt: Date.now(),
          baseSha: splitNote.blobSha,
        });
      }
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty, splitDirty, flushDraft, currentId, splitPath, splitNote, splitDraft]);

  const save = useCallback(
    async (force = false): Promise<boolean> => {
      if (!currentId || !note || busy === 'save') return false;
      setBusy('save');
      setSaveError(null);
      try {
        const result = await api.saveNote(
          currentId,
          note.path,
          draft,
          force ? undefined : note.blobSha,
        );
        setNote(result.note);
        setDraft(result.note.content);
        setDirty(false);
        setConflict(null);
        setSaveError(null);
        setLastSavedAt(new Date().toISOString());
        setDraftSavedAt(null);
        setRecoveredDraft(null);
        clearDraft(currentId, result.note.path);
        setTabs((previous) =>
          previous.map((tab) =>
            tab.path === result.note.path
              ? { ...tab, title: result.note.title, dirty: false }
              : tab,
          ),
        );
        setStatus((previous) =>
          previous ? { ...previous, ahead: previous.ahead + 1 } : previous,
        );
        setVaults((previous) =>
          previous.map((vault) =>
            vault.id === currentId ? { ...vault, syncState: result.syncState } : vault,
          ),
        );
        setToast(
          result.push && !result.push.ok
            ? `Сохранено локально, push не удался: ${result.push.error ?? 'ошибка'}`
            : `Сохранено · коммит ${result.commit.short}`,
        );
        return true;
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.status === 409 &&
          err.details &&
          typeof err.details === 'object' &&
          'current' in err.details
        ) {
          setConflict((err.details as { current: Note }).current);
        } else {
          setSaveError(describeError(err));
        }
        return false;
      } finally {
        setBusy(null);
      }
    },
    [currentId, note, draft, busy],
  );

  const saveSplit = useCallback(
    async (force = false): Promise<boolean> => {
      if (!currentId || !splitNote || splitSaving) return false;
      setSplitSaving(true);
      try {
        const result = await api.saveNote(
          currentId,
          splitNote.path,
          splitDraft,
          force ? undefined : splitNote.blobSha,
        );
        setSplitNote(result.note);
        setSplitDraft(result.note.content);
        setSplitDirty(false);
        setSplitConflict(null);
        setSplitLastSavedAt(new Date().toISOString());
        setSplitDraftSavedAt(null);
        setSplitRecoveredDraft(null);
        clearDraft(currentId, result.note.path);
        setTabs((previous) =>
          previous.map((tab) =>
            tab.path === result.note.path
              ? { ...tab, title: result.note.title, dirty: false }
              : tab,
          ),
        );
        setStatus((previous) =>
          previous ? { ...previous, ahead: previous.ahead + 1 } : previous,
        );
        setVaults((previous) =>
          previous.map((vault) =>
            vault.id === currentId ? { ...vault, syncState: result.syncState } : vault,
          ),
        );
        setToast(
          result.push && !result.push.ok
            ? `Сохранено локально, push не удался: ${result.push.error ?? 'ошибка'}`
            : `Сохранено · коммит ${result.commit.short}`,
        );
        return true;
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.status === 409 &&
          err.details &&
          typeof err.details === 'object' &&
          'current' in err.details
        ) {
          setSplitConflict((err.details as { current: Note }).current);
        } else {
          setError(describeError(err));
        }
        return false;
      } finally {
        setSplitSaving(false);
      }
    },
    [currentId, splitNote, splitDraft, splitSaving],
  );

  const closeSplit = useCallback((force = false) => {
    if (!force && splitDirty && splitPath && splitNote && currentId) {
      setSplitCloseOpen(true);
      return;
    }
    if (splitDirty && splitPath && splitNote && currentId) {
      writeDraft(currentId, splitPath, {
        content: splitDraft,
        savedAt: Date.now(),
        baseSha: splitNote.blobSha,
      });
    }
    setSplitOpen(false);
    setSplitPath(null);
    setSplitNote(null);
    setSplitDraft('');
    setSplitDirty(false);
    setSplitConflict(null);
    setSplitRecoveredDraft(null);
    setSplitDraftSavedAt(null);
    setSplitCloseOpen(false);
  }, [splitDirty, splitPath, splitNote, currentId, splitDraft]);

  const toggleSplit = useCallback(() => {
    if (splitOpen) {
      closeSplit();
      return;
    }
    const candidate = tabs.find((tab) => tab.path !== activePath) ?? tabs[0];
    if (candidate) openInSplit(candidate.path);
    else setToast('Откройте вторую заметку, чтобы разделить экран');
  }, [splitOpen, closeSplit, tabs, activePath, openInSplit]);

  const revertSplit = useCallback(() => {
    if (!splitNote) return;
    setSplitDraft(splitNote.content);
    setSplitDirty(false);
    setSplitRecoveredDraft(null);
    setSplitDraftSavedAt(null);
    if (currentId) clearDraft(currentId, splitNote.path);
    setToast('Изменения во второй панели отменены');
  }, [splitNote, currentId]);

  const restoreSplitDraft = useCallback(() => {
    if (!splitRecoveredDraft) return;
    setSplitDraft(splitRecoveredDraft.content);
    setSplitDirty(splitRecoveredDraft.content !== (splitNote?.content ?? ''));
    setSplitDraftSavedAt(splitRecoveredDraft.savedAt);
    setSplitRecoveredDraft(null);
    setToast('Черновик второй панели восстановлен');
  }, [splitRecoveredDraft, splitNote]);

  const discardSplitDraft = useCallback(() => {
    if (currentId && splitNote) clearDraft(currentId, splitNote.path);
    setSplitRecoveredDraft(null);
    setSplitDraftSavedAt(null);
  }, [currentId, splitNote]);

  const revertDraft = useCallback(() => {
    if (!note) return;
    setDraft(note.content);
    setDirty(false);
    setDraftSavedAt(null);
    setRecoveredDraft(null);
    if (currentId) clearDraft(currentId, note.path);
    setTabs((previous) =>
      previous.map((tab) => (tab.path === note.path ? { ...tab, dirty: false } : tab)),
    );
    setToast('Изменения отменены');
  }, [note, currentId]);

  const restoreDraft = useCallback(() => {
    if (!recoveredDraft) return;
    setDraft(recoveredDraft.content);
    const isDirty = recoveredDraft.content !== (note?.content ?? '');
    setDirty(isDirty);
    setDraftSavedAt(recoveredDraft.savedAt);
    setRecoveredDraft(null);
    setTabs((previous) =>
      previous.map((tab) =>
        tab.path === note?.path ? { ...tab, dirty: isDirty } : tab,
      ),
    );
    setToast('Черновик восстановлен');
  }, [recoveredDraft, note]);

  const discardRecoveredDraft = useCallback(() => {
    if (currentId && note) clearDraft(currentId, note.path);
    setRecoveredDraft(null);
    setDraftSavedAt(null);
  }, [currentId, note]);

  const changeDraft = useCallback(
    (value: string) => {
      setDraft(value);
      const isDirty = value !== (note?.content ?? '');
      setDirty(isDirty);
      setTabs((previous) => {
        const tab = previous.find((item) => item.path === note?.path);
        if (!tab || Boolean(tab.dirty) === isDirty) return previous;
        return previous.map((item) =>
          item.path === note?.path ? { ...item, dirty: isDirty } : item,
        );
      });
    },
    [note],
  );

  const sync = useCallback(async () => {
    if (!currentId || busy) return;
    setBusy('sync');
    try {
      const result = await api.sync(currentId);
      setVaults((previous) =>
        previous.map((vault) => (vault.id === currentId ? result.vault : vault)),
      );
      const info = await api.vault(currentId);
      setStatus(info.status);
      const nextTree = await refreshTree(currentId);
      if (activePath && pathExists(nextTree, activePath)) {
        await loadNote(currentId, activePath);
      }
      setToast(
        result.pull && !result.pull.ok
          ? `Синхронизация: ${result.pull.message ?? 'конфликт'}`
          : `Готово · ${result.notes} ${pluralNotes(result.notes)}`,
      );
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  }, [currentId, busy, activePath, refreshTree, loadNote]);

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

  const activeDir = selectedDir;

  const createEntry = useCallback(
    async (name: string) => {
      if (!currentId || !createDialog) throw new Error(`${TERMS.repository} не выбран`);
      const { kind, dir } = createDialog;

      if (kind === 'note') {
        const result = await api.createNote(currentId, name, dir || undefined);
        setVaults((previous) =>
          previous.map((vault) =>
            vault.id === currentId ? { ...vault, syncState: result.syncState } : vault,
          ),
        );
        await refreshTree(currentId);
        await loadNote(currentId, result.note.path);
        setMainView('note');
        void loadPages(currentId);
        setToast('Заметка создана и закоммичена');
        return;
      }

      const path = dir ? `${dir}/${name}` : name;
      const result = await api.createFolder(currentId, path);
      setVaults((previous) =>
        previous.map((vault) =>
          vault.id === currentId ? { ...vault, syncState: result.syncState } : vault,
        ),
      );
      await refreshTree(currentId);
      void loadPages(currentId);
      setToast(`Папка «${path}» создана · коммит ${result.commit.short}`);
    },
    [currentId, createDialog, refreshTree, loadNote, loadPages],
  );

  const relocateOpenNote = useCallback(
    async (from: string, to: string, isDir: boolean, title?: string) => {
      if (!currentId) return;

      setTabs((previous) =>
        previous.map((tab) => {
          const nextPath = relocatePath(tab.path, from, to);
          if (nextPath === tab.path) return tab;
          return {
            ...tab,
            path: nextPath,
            title: isDir ? tab.title : (title ?? baseOf(nextPath).replace(/\.md$/i, '')),
          };
        }),
      );
      setOpenDirs((previous) => {
        const next = new Set<string>();
        for (const dir of previous) next.add(relocatePath(dir, from, to));
        return next;
      });

      if (activePath) {
        const nextActive = relocatePath(activePath, from, to);
        if (nextActive !== activePath) {
          await loadNote(currentId, nextActive);
        }
      }
    },
    [currentId, activePath, loadNote],
  );

  const renameEntry = useCallback(
    async (name: string) => {
      if (!currentId || !renameTarget) return;
      if (dirty && (activePath === renameTarget || activePath?.startsWith(`${renameTarget}/`))) {
        throw new Error('Сначала сохраните изменения в открытой заметке');
      }

      const node = findTreeNode(tree, renameTarget);
      const isDir = node?.type === 'dir';
      const dir = dirOf(renameTarget);
      let nextName = name.trim();
      if (!isDir && /\.md$/i.test(renameTarget) && !/\.md$/i.test(nextName)) {
        nextName = `${nextName}.md`;
      }
      const to = dir ? `${dir}/${nextName}` : nextName;
      if (to === renameTarget) return;

      const result = await api.movePath(currentId, renameTarget, to);
      const nextTree = await refreshTree(currentId);
      await relocateOpenNote(renameTarget, to, Boolean(isDir), nextName.replace(/\.md$/i, ''));
      setVaults((previous) =>
        previous.map((vault) =>
          vault.id === currentId ? { ...vault, syncState: result.syncState } : vault,
        ),
      );
      if (activePath && !findTreeNode(nextTree, relocatePath(activePath, renameTarget, to))) {
        // The active note moved out of the tree; open the first available note.
        const nextPath = firstNotePath(nextTree);
        if (nextPath) await loadNote(currentId, nextPath);
      }
      setToast(
        result.linksUpdated > 0
          ? `Переименовано · обновлено ссылок: ${result.linksUpdated}`
          : 'Переименовано и закоммичено',
      );
    },
    [currentId, renameTarget, dirty, activePath, tree, refreshTree, relocateOpenNote, loadNote],
  );

  const previewRename = useCallback(
    async (name: string) => {
      if (!currentId || !renameTarget) return null;
      const node = findTreeNode(tree, renameTarget);
      const isDir = node?.type === 'dir';
      const dir = dirOf(renameTarget);
      let nextName = name.trim();
      if (!isDir && /\.md$/i.test(renameTarget) && !/\.md$/i.test(nextName)) {
        nextName = `${nextName}.md`;
      }
      const to = dir ? `${dir}/${nextName}` : nextName;
      if (to === renameTarget) return null;
      return api.previewMovePath(currentId, renameTarget, to);
    },
    [currentId, renameTarget, tree],
  );

  const performMoveTo = useCallback(
    async (from: string, to: string) => {
      if (!currentId) return;
      if (dirty && (activePath === from || activePath?.startsWith(`${from}/`))) {
        throw new Error('Сначала сохраните изменения в открытой заметке');
      }
      const node = findTreeNode(tree, from);
      const isDir = node?.type === 'dir';

      const result = await api.movePath(currentId, from, to);
      await refreshTree(currentId);
      await relocateOpenNote(from, to, Boolean(isDir));
      setVaults((previous) =>
        previous.map((vault) =>
          vault.id === currentId ? { ...vault, syncState: result.syncState } : vault,
        ),
      );
      setToast(
        result.linksUpdated > 0
          ? `Перемещено · обновлено ссылок: ${result.linksUpdated}`
          : 'Перемещено и закоммичено',
      );
    },
    [currentId, tree, refreshTree, relocateOpenNote, dirty, activePath],
  );

  const performMove = useCallback(async () => {
    if (!moveRequest) return;
    await performMoveTo(moveRequest.from, moveRequest.to);
    setMoveRequest(null);
  }, [moveRequest, performMoveTo]);

  const moveEntry = useCallback(
    (from: string, toDir: string) => {
      if (!currentId) return;
      if (dirty && (activePath === from || activePath?.startsWith(`${from}/`))) {
        setError('Сначала сохраните изменения в открытой заметке');
        return;
      }

      const currentDir = dirOf(from);
      const to = toDir ? `${toDir}/${baseOf(from)}` : baseOf(from);
      if (to === from || currentDir === toDir) return;

      if (!(userSettings?.editor.confirmMove ?? true)) {
        void performMoveTo(from, to).catch((err) => setError(describeError(err)));
        return;
      }
      setMoveRequest({ from, to });
    },
    [currentId, dirty, activePath, userSettings, performMoveTo],
  );

  const removeEntry = useCallback(async () => {
    if (!currentId || !deleteTarget) return;
    if (dirty && (activePath === deleteTarget || activePath?.startsWith(`${deleteTarget}/`))) {
      throw new Error('Сначала сохраните изменения в открытой заметке');
    }

    const result = await api.deletePath(currentId, deleteTarget);
    const nextTree = await refreshTree(currentId);

    setTabs((previous) =>
      previous.filter(
        (tab) => tab.path !== deleteTarget && !tab.path.startsWith(`${deleteTarget}/`),
      ),
    );

    if (activePath === deleteTarget || activePath?.startsWith(`${deleteTarget}/`)) {
      const nextPath = firstNotePath(nextTree);
      if (nextPath) {
        await loadNote(currentId, nextPath);
      } else {
        setNote(null);
        setDraft('');
        setActivePath(null);
      }
    }

    setVaults((previous) =>
      previous.map((vault) =>
        vault.id === currentId ? { ...vault, syncState: result.syncState } : vault,
      ),
    );
    setToast(
      result.type === 'dir'
        ? `Папка удалена · файлов: ${result.files}`
        : 'Заметка удалена и закоммичена',
    );
  }, [currentId, deleteTarget, dirty, activePath, refreshTree, loadNote]);

  const uploadAttachmentFor = useCallback(
    async (notePath: string, file: File) => {
      if (!currentId) throw new Error('Сначала откройте заметку');
      const result = await api.uploadAttachment(currentId, file);
      setVaults((previous) =>
        previous.map((vault) =>
          vault.id === currentId ? { ...vault, syncState: result.syncState } : vault,
        ),
      );
      const relative = relativeFilePath(notePath, result.path);
      const alt = file.name.replace(/\.[^.]+$/, '').replace(/[[\]]/g, '').trim() || 'файл';
      setToast(`Вложение загружено · коммит ${result.commit.short}`);
      return file.type.startsWith('image/')
        ? `![${alt}](${relative})`
        : `[${alt}](${relative})`;
    },
    [currentId],
  );

  const attachFile = useCallback(
    async (file: File) => {
      if (!note) throw new Error('Сначала откройте заметку');
      return uploadAttachmentFor(note.path, file);
    },
    [note, uploadAttachmentFor],
  );

  const attachSplitFile = useCallback(
    async (file: File) => {
      if (!splitNote) throw new Error('Сначала откройте заметку');
      return uploadAttachmentFor(splitNote.path, file);
    },
    [splitNote, uploadAttachmentFor],
  );

  const handleRestored = useCallback(
    async (path: string) => {
      if (!currentId) return;
      await loadNote(currentId, path);
      const info = await api.vault(currentId).catch(() => null);
      if (info) {
        setVaults((previous) =>
          previous.map((vault) => (vault.id === currentId ? info.vault : vault)),
        );
        setStatus(info.status);
      }
      setHistoryOpen(false);
      setHistoryPath(null);
      setToast('Версия восстановлена — создан новый коммит');
    },
    [currentId, loadNote],
  );

  const switchWorkspace = useCallback(
    (nextId: string) => {
      if (nextId === workspaceId) return;
      flushDraft();
      localStorage.setItem(LAST_WORKSPACE, nextId);
      setWorkspaceId(nextId);
      setAccessIssue(null);
      navigate(HOME);
    },
    [workspaceId, flushDraft, navigate],
  );

  const handleWorkspaceDeleted = useCallback(
    (next: Workspace[]) => {
      setWorkspaces(next);
      if (!next.some((workspace) => workspace.id === workspaceId)) {
        const first = next[0];
        if (first) {
          localStorage.setItem(LAST_WORKSPACE, first.id);
          setWorkspaceId(first.id);
          setVaults([]);
          setCurrentId(null);
        }
      }
      setToast(`${TERMS.organization} удалена`);
    },
    [workspaceId],
  );

  const handleWorkspaceCreated = useCallback(
    (workspace: Workspace, next: Workspace[], vault?: Vault) => {
      setWorkspaces(next);
      localStorage.setItem(LAST_WORKSPACE, workspace.id);
      setWorkspaceId(workspace.id);
      if (vault) {
        localStorage.setItem(LAST_VAULT, vault.id);
        setVaults([vault]);
        setCurrentId(vault.id);
      }
      setToast(`${TERMS.organization} «${workspace.name}» создана`);
    },
    [],
  );

  const handleConnected = useCallback((vault: Vault) => {
    setVaults((previous) =>
      previous.some((item) => item.id === vault.id)
        ? previous.map((item) => (item.id === vault.id ? vault : item))
        : [...previous, vault],
    );
    localStorage.setItem(LAST_VAULT, vault.id);
    setCurrentId(vault.id);
    setToast(
      vault.notesCount > 0
        ? `${TERMS.repository} подключён · ${vault.notesCount} ${pluralNotes(vault.notesCount)}`
        : `${TERMS.repository} подключён · пока пустой`,
    );
  }, []);

  const switchVault = useCallback(
    (nextId: string) => {
      if (nextId === currentId) return;
      flushDraft();
      localStorage.setItem(LAST_VAULT, nextId);
      setCurrentId(nextId);
      setAccessIssue(null);
      navigate(HOME);
    },
    [currentId, flushDraft, navigate],
  );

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

  const closeTab = useCallback(
    (path: string, force = false) => {
      const index = tabs.findIndex((tab) => tab.path === path);
      if (!force && path === activePath && dirty) {
        setCloseRequest(path);
        return;
      }
      const next = tabs.filter((tab) => tab.path !== path);
      setTabs(next);
      if (path === activePath) {
        const neighbour = next[Math.max(0, index - 1)] ?? next[0];
        if (neighbour && currentId) {
          void loadNote(currentId, neighbour.path);
        } else {
          setNote(null);
          setActivePath(null);
          setDraft('');
          setDirty(false);
          setMainView('home');
        }
      }
    },
    [tabs, activePath, dirty, currentId, loadNote],
  );

  const finishBulkClose = useCallback(
    (next: Tab[], preferred: string | null) => {
      flushDraft();
      setTabs(next);

      const preferredExists = preferred && next.some((tab) => tab.path === preferred);
      const activeExists = activePath && next.some((tab) => tab.path === activePath);
      const target = preferredExists ? preferred : activeExists ? activePath : next[0]?.path ?? null;

      if (!target) {
        setNote(null);
        setDraft('');
        setActivePath(null);
        setDirty(false);
        setMainView('home');
        return;
      }
      if (target !== activePath && currentId) void loadNote(currentId, target);
    },
    [flushDraft, activePath, currentId, loadNote],
  );

  const closeOtherTabs = useCallback(
    (path: string) => {
      const kept = tabs.find((tab) => tab.path === path);
      if (kept) finishBulkClose([kept], path);
    },
    [tabs, finishBulkClose],
  );

  const closeTabsToRight = useCallback(
    (path: string) => {
      const index = tabs.findIndex((tab) => tab.path === path);
      if (index < 0) return;
      const next = tabs.slice(0, index + 1);
      finishBulkClose(next, next.some((tab) => tab.path === activePath) ? activePath : path);
    },
    [tabs, activePath, finishBulkClose],
  );

  const closeAllTabs = useCallback(() => {
    finishBulkClose([], null);
  }, [finishBulkClose]);

  const wikiExists = useCallback(
    (target: string) => Boolean(resolveNoteTarget(tree, target)),
    [tree],
  );

  const createFromWiki = useCallback(
    (target: string) => {
      const clean = target.split('#')[0].trim().replace(/\.md$/i, '');
      if (!clean) return;
      const parts = clean.split('/').filter(Boolean);
      const name = parts.pop() ?? clean;
      const dir = parts.length > 0 ? parts.join('/') : activeDir;
      setCreateDialog({ kind: 'note', dir, initialTitle: name });
    },
    [activeDir],
  );

  const openWiki = useCallback(
    (target: string) => {
      const resolved = resolveNoteTarget(tree, target);
      if (resolved) {
        openNote(resolved);
      } else {
        createFromWiki(target);
      }
    },
    [tree, openNote, createFromWiki],
  );

  const openWikiInSplit = useCallback(
    (target: string) => {
      const resolved = resolveNoteTarget(tree, target);
      if (resolved) {
        openInSplit(resolved);
      } else {
        createFromWiki(target);
      }
    },
    [tree, openInSplit, createFromWiki],
  );

  const toggleDir = useCallback((path: string) => {
    setOpenDirs((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save();
      }
      if (mod && event.shiftKey && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        setPanelOpen((value) => !value);
      }
      if (mod && event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setFocusMode((value) => !value);
      }
      if (mod && event.key === ',') {
        event.preventDefault();
        setSettingsOpen(true);
      }
      if (mod && event.key.toLowerCase() === 'e') {
        event.preventDefault();
        setMode((current) =>
          current === 'reading' ? 'live' : current === 'live' ? 'source' : 'reading',
        );
      }
      if (event.key === 'Escape') {
        setFocusMode(false);
        setHistoryOpen(false);
        setConnectOpen(false);
        setSettingsOpen(false);
        setVaultSettingsOpen(false);
        setCloseRequest(null);
        setRevertOpen(false);
        setCreateDialog(null);
        setRenameTarget(null);
        setDeleteTarget(null);
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [save]);

  if (accessIssue) {
    return (
      <div className="access-denied">
        <div className="access-denied-card" role="alert">
          <h1>{accessIssue.title}</h1>
          <p>{accessIssue.message}</p>
          <div className="access-denied-actions">
            <button type="button" className="btn primary" onClick={goHome}>
              На главную
            </button>
            <button type="button" className="btn" onClick={() => window.location.reload()}>
              Повторить
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (loadingVaults) {
    return (
      <div className="splash">
        <IconSpinner className="spin" />
        <span>Загрузка…</span>
      </div>
    );
  }

  const currentWorkspace =
    workspaces.find((workspace) => workspace.id === workspaceId) ?? workspaces[0] ?? null;
  const organizationWorkspaces = workspaces.filter(
    (workspace) => workspace.kind === 'organization',
  );

  if (!vaults.length) {
    return (
      <>
        {systemAdminOpen ? (
          <div className="admin-page-standalone">
            <SystemAdminDialog
              variant="page"
              currentUserId={session.user.id}
              onClose={() => {
                const tab = adminTabs.find((item) => item.id === 'system');
                if (tab) closeAdminTab(tab);
                else setSystemAdminOpen(false);
              }}
              onCreateOrganization={() => {
                const tab = adminTabs.find((item) => item.id === 'system');
                if (tab) closeAdminTab(tab);
                else setSystemAdminOpen(false);
                setCreateWorkspaceOpen(true);
              }}
            />
          </div>
        ) : membersWorkspace ? (
          <div className="admin-page-standalone">
            <WorkspaceMembersDialog
              workspace={membersWorkspace}
              currentUserId={session.user.id}
              onClose={() => setMembersWorkspace(null)}
              onDeleted={handleWorkspaceDeleted}
              variant="page"
              onConnectVault={() => setConnectOpen(true)}
            />
          </div>
        ) : (
          <WorkspaceEmpty
            user={session.user}
            workspaces={workspaces}
            workspaceId={workspaceId}
            onSwitchWorkspace={switchWorkspace}
            onCreateWorkspace={() => setCreateWorkspaceOpen(true)}
            onOrganizations={() => setOrganizationsOpen(true)}
            onAdmin={showOrganizationAdmin}
            onConnect={() => setConnectOpen(true)}
            onSystemAdmin={session.user.isSystemAdmin ? showSystemAdmin : undefined}
            onLogout={() => void onLogout()}
          />
        )}
        {connectOpen && (
          <ConnectDialog
            onClose={() => setConnectOpen(false)}
            onConnected={handleConnected}
            workspaceId={workspaceId}
          />
        )}
        {createWorkspaceOpen && (
          <CreateWorkspaceDialog
            onClose={() => setCreateWorkspaceOpen(false)}
            onCreated={handleWorkspaceCreated}
          />
        )}
        {organizationsOpen && (
          <OrganizationsDialog
            workspaces={workspaces}
            currentWorkspaceId={workspaceId}
            onClose={() => setOrganizationsOpen(false)}
            onOpen={(id) => {
              setOrganizationsOpen(false);
              switchWorkspace(id);
            }}
            onAdmin={(workspace) => {
              setOrganizationsOpen(false);
              showOrganizationAdmin(workspace);
            }}
            onCreate={() => {
              setOrganizationsOpen(false);
              setCreateWorkspaceOpen(true);
            }}
          />
        )}
      </>
    );
  }

  const activeVault = currentVault;
  if (!activeVault) {
    return (
      <div className="splash">
        <IconSpinner className="spin" />
        <span>{`Выбор ${TERMS.repositoryGenitive}…`}</span>
      </div>
    );
  }
  const syncState = activeVault.syncState;
  const syncLabel = SYNC_LABELS[syncState] ?? 'Синхронизировано';

  return (
    <div
      className={[
        'app',
        mobileNavOpen ? 'mobile-nav-open' : '',
        focusMode ? 'focus-mode' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={
        {
          '--sidebar-width': `${sidebarWidth}px`,
          '--panel-width': `${panelWidth}px`,
        } as CSSProperties
      }
    >
      <WorkspaceTopbar
        displayName={displayName}
        email={session.user.email}
        isSystemAdmin={session.user.isSystemAdmin}
        menuOpen={menuOpen}
        mobileOpen={mobileNavOpen}
        syncTone={
          busy === 'sync'
            ? 'syncing'
            : status?.dirty
              ? 'dirty'
              : activeVault.syncState === 'error'
                ? 'error'
                : 'ok'
        }
        syncLabel={syncLabel}
        context={
          <ContextSwitcher
            workspaces={workspaces}
            workspaceId={workspaceId}
            currentWorkspace={currentWorkspace}
            vaults={vaults}
            vaultId={activeVault.id}
            branch={status?.branch ?? activeVault.defaultBranch}
            ahead={status?.ahead ?? 0}
            behind={status?.behind ?? 0}
            onSwitchWorkspace={switchWorkspace}
            onSwitchVault={switchVault}
            onCreateOrganization={() => setCreateWorkspaceOpen(true)}
            onOrganizations={() => setOrganizationsOpen(true)}
            onAdmin={() => {
              if (currentWorkspace) showOrganizationAdmin(currentWorkspace);
            }}
            onConnect={() => setConnectOpen(true)}
            onSync={() => void sync()}
            onHistory={() => {
              setHistoryPath(null);
              setHistoryOpen(true);
            }}
            syncing={busy === 'sync'}
          />
        }
        search={
          <SearchBox
            vaultId={activeVault.id}
            notes={searchNotes}
            notesOnly={notesOnly}
            workspaces={workspaces}
            workspaceId={workspaceId ?? activeVault.workspaceId}
            onOpenNote={openNote}
            onNewNote={() => setCreateDialog({ kind: 'note', dir: activeDir })}
            onNewFolder={() => setCreateDialog({ kind: 'folder', dir: activeDir })}
            onSync={() => void sync()}
            onHistory={() => {
              if (!activePath) return;
              setHistoryPath(activePath);
              setHistoryOpen(true);
            }}
            onToggleMode={() =>
              setMode((current) =>
                current === 'reading' ? 'live' : current === 'live' ? 'source' : 'reading',
              )
            }
            onToggleNotesOnly={toggleNotesOnly}
            onConnect={() => setConnectOpen(true)}
            onSettings={() => setSettingsOpen(true)}
            onVaultSettings={() => setVaultSettingsOpen(true)}
            onFocusMode={() => setFocusMode((value) => !value)}
            onSwitchWorkspace={switchWorkspace}
            onToggleTheme={toggleTheme}
          />
        }
        onToggleMenu={() => setMenuOpen((value) => !value)}
        onCloseMenu={() => setMenuOpen(false)}
        onToggleMobile={() => setMobileNavOpen((value) => !value)}
        onSettings={() => {
          setMenuOpen(false);
          setSettingsOpen(true);
        }}
        onOrganizations={() => {
          setMenuOpen(false);
          setOrganizationsOpen(true);
        }}
        onSystemAdmin={() => {
          setMenuOpen(false);
          showSystemAdmin();
        }}
        onLogout={() => {
          setMenuOpen(false);
          void onLogout();
        }}
      />

      {mobileNavOpen && (
        <div className="mobile-scrim" onClick={() => setMobileNavOpen(false)} />
      )}

      <div className="shell">
        <nav className="ribbon" aria-label="Навигация по базе знаний">
          <button
            className={mainView === 'home' ? 'icon-btn ribbon-nav active' : 'icon-btn ribbon-nav'}
            onClick={goHome}
            title="Обзор"
            aria-label="Обзор"
          >
            <HomeIcon />
          </button>
          <button
            className={mainView === 'all' ? 'icon-btn ribbon-nav active' : 'icon-btn ribbon-nav'}
            onClick={() => {
              setPageFolder('');
              setMainView('all');
            }}
            title="Все страницы"
            aria-label="Все страницы"
          >
            <PagesIcon />
          </button>
          <button
            className={mainView === 'favorites' ? 'icon-btn ribbon-nav active' : 'icon-btn ribbon-nav'}
            onClick={() => setMainView('favorites')}
            title="Избранное"
            aria-label="Избранное"
          >
            <StarIcon />
            {favorites.length > 0 && <span className="ribbon-badge">{favorites.length}</span>}
          </button>
          <button
            className={mainView === 'search' ? 'icon-btn ribbon-nav active' : 'icon-btn ribbon-nav'}
            onClick={openSearchPage}
            title="Поиск по базе (Ctrl+K — быстрый)"
            aria-label="Поиск"
          >
            <SearchIcon />
          </button>
          <button
            className={mainView === 'activity' ? 'icon-btn ribbon-nav active' : 'icon-btn ribbon-nav'}
            onClick={() => setMainView('activity')}
            title="Недавние изменения"
            aria-label="Недавние изменения"
          >
            <ClockIcon />
          </button>
          <button
            className={mainView === 'health' ? 'icon-btn ribbon-nav active' : 'icon-btn ribbon-nav'}
            onClick={() => setMainView('health')}
            title="Состояние базы"
            aria-label="Состояние базы"
          >
            <HealthIcon />
          </button>

          <span className="ribbon-sep" />
          <span className="ribbon-spacer" />

          <button
            className="icon-btn"
            onClick={() => {
              setHistoryPath(null);
              setHistoryOpen(true);
            }}
            title="История коммитов"
            aria-label="История коммитов"
          >
            <HistoryIcon />
          </button>
          <button
            className="icon-btn"
            onClick={() => void sync()}
            disabled={busy === 'sync'}
            title="Синхронизировать"
            aria-label="Синхронизировать"
          >
            <RefreshIcon />
          </button>
          <button
            className="icon-btn"
            onClick={() => setConnectOpen(true)}
            title={`Подключить ${TERMS.repositoryLower}`}
            aria-label={`Подключить ${TERMS.repositoryLower}`}
          >
            <PlusIcon />
          </button>
        </nav>

        <Sidebar
          tree={visibleTree}
          openDirs={openDirs}
          activePath={activePath}
          loading={treeLoading}
          notesCount={activeVault.notesCount}
          notesOnly={notesOnly}
          onToggleNotesOnly={toggleNotesOnly}
          activeDir={activeDir}
          onSelectDir={setSelectedDir}
          onOpenFolder={showFolderToc}
          onToggle={toggleDir}
          onCreateNote={(dir) => setCreateDialog({ kind: 'note', dir })}
          onCreateFolder={(dir) => setCreateDialog({ kind: 'folder', dir })}
          onRename={(path) => setRenameTarget(path)}
          onDelete={(path) => setDeleteTarget(path)}
          onMove={(from, toDir) => void moveEntry(from, toDir)}
          onCopyToOrganization={
            currentWorkspace?.kind === 'personal' && organizationWorkspaces.length > 0
              ? async (path, kind) => {
                  const needsSave =
                    dirty &&
                    note &&
                    (kind === 'note' ? note.path === path : note.path.startsWith(`${path}/`));
                  if (needsSave && !(await save())) return;
                  setCopySource({
                    vaultId: activeVault.id,
                    path,
                    title: path.split('/').pop() || path,
                    kind,
                  });
                }
              : undefined
          }
          vaultName={activeVault.name}
          onVaultSettings={() => setVaultSettingsOpen(true)}
          revealedPath={revealedPath}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
          onResizeStart={startResize('sidebar')}
          onResizeReset={() => setSidebarWidth(264)}
          onCollapseAll={() => setOpenDirs(new Set())}
          view={mainView}
          onOpenHome={goHome}
          onOpenAll={() => {
            setMainView('all');
            setPageFolder('');
          }}
          onOpenFavorites={() => setMainView('favorites')}
          favoritesCount={favorites.length}
          onOpenSearch={openSearchPage}
          onOpenHealth={() => setMainView('health')}
          onOpenActivity={() => setMainView('activity')}
          onOpen={(path) => {
            setMobileNavOpen(false);
            openNote(path);
          }}
        />

        <main className={panelOpen ? 'workspace has-panel' : 'workspace'}>
          {(systemAdminOpen || membersWorkspace) && (
            <AdminTabsBar
              tabs={adminTabs}
              activeId={activeAdminId}
              onActivate={activateAdminTab}
              onClose={closeAdminTab}
            />
          )}
          {systemAdminOpen ? (
            <SystemAdminDialog
              variant="page"
              currentUserId={session.user.id}
              onClose={() => setSystemAdminOpen(false)}
              onCreateOrganization={() => {
                setSystemAdminOpen(false);
                setCreateWorkspaceOpen(true);
              }}
            />
          ) : folderTocPath !== null ? (
            <FolderTocPage
              vaultId={activeVault.id}
              path={folderTocPath}
              onBack={goHome}
              onOpenNote={openNote}
              onCreateNote={(dir) => setCreateDialog({ kind: 'note', dir })}
              onDenied={() => {
                setFolderTocPath(null);
                setAccessIssue({
                  title: 'Нет доступа',
                  message: 'У вас нет прав на просмотр этой папки в данном хранилище.',
                });
              }}
            />
          ) : membersWorkspace ? (
            <WorkspaceMembersDialog
              variant="page"
              workspace={membersWorkspace}
              currentUserId={session.user.id}
              onClose={() => {
                const tab = adminTabs.find((item) => item.id === `org:${membersWorkspace.id}`);
                if (tab) closeAdminTab(tab);
                else setMembersWorkspace(null);
              }}
              onDeleted={handleWorkspaceDeleted}
              onConnectVault={() => setConnectOpen(true)}
            />
          ) : (
            <>
          {mainView === 'note' && (
          <>
          <TabsBar
            tabs={tabs}
            activePath={activePath}
            dragTab={dragTab}
            dropTarget={dropTarget}
            tabElementsRef={tabElementsRef}
            flipSnapshotRef={flipSnapshotRef}
            onOpen={openNote}
            onClose={closeTab}
            onOpenSplit={openInSplit}
            onCloseOthers={closeOtherTabs}
            onCloseRight={closeTabsToRight}
            onCloseAll={closeAllTabs}
            onDragTab={setDragTab}
            onDropTarget={setDropTarget}
            onReorder={reorderTabs}
          />

          <NoteArea
            splitOpen={splitOpen}
            panelOpen={panelOpen}
            error={error}
            onDismissError={() => setError(null)}
            onSaveSplit={() => void saveSplit()}
            primary={{
              vaultId: activeVault.id,
              note,
              mode,
              draft,
              dirty,
              saving: busy === 'save',
              conflict,
              hasNotes,
              onMode: setMode,
              onDraft: changeDraft,
              onSave: (force) => void save(force),
              onReload: () => {
                if (currentId && note) void loadNote(currentId, note.path);
              },
              onWiki: openWiki,
              onOpenNote: openNote,
              onHistory: () => {
                setHistoryPath(activePath);
                setHistoryOpen(true);
              },
              onCreate: () => setCreateDialog({ kind: 'note', dir: activeDir }),
              onAttach: attachFile,
              wikiTargets,
              wikiExists,
              spellcheck: userSettings?.editor.spellcheck ?? true,
              wikiAutocomplete: userSettings?.editor.wikiAutocomplete ?? true,
              savedAt: lastSavedAt,
              draftSavedAt,
              draftSaving,
              recoveredDraft,
              onRestoreDraft: restoreDraft,
              onDiscardDraft: discardRecoveredDraft,
              onRevert: () => setRevertOpen(true),
              onRevealPath: revealInTree,
              onCopyToOrganization:
                currentWorkspace?.kind === 'personal' &&
                organizationWorkspaces.length > 0 &&
                note
                  ? async () => {
                      if (dirty && !(await save())) return;
                      setCopySource({
                        vaultId: activeVault.id,
                        path: note.path,
                        title: note.title || note.path,
                        kind: 'note',
                      });
                    }
                  : undefined,
              jumpLine,
              onJumpHandled: () => setJumpLine(null),
              onCopyLink: () => {
                const slug = currentWorkspace?.slug;
                if (!note || !slug) return;
                const url = `${window.location.origin}/o/${slug}/${activeVault.id}/n/${encodePath(note.path)}`;
                void navigator.clipboard.writeText(url).then(
                  () => setToast('Ссылка скопирована'),
                  () => setError('Не удалось скопировать ссылку'),
                );
              },
              onSplit: toggleSplit,
              splitActive: splitOpen,
              panelOpen,
              onTogglePanel: () => {
                if (splitOpen) setSplitOpen(false);
                setPanelOpen((value) => !value);
              },
              saveError,
              onRetrySave: () => void save(),
              onClose: () => {
                if (activePath) closeTab(activePath);
              },
              previousPage,
              nextPage,
              favorite: note ? favorites.includes(note.path) : false,
              onToggleFavorite: () => {
                if (note) toggleFavorite(note.path);
              },
            }}
            secondary={
              splitOpen
                ? {
                    vaultId: activeVault.id,
                    note: splitNote,
                    mode: splitMode,
                    draft: splitDraft,
                    dirty: splitDirty,
                    saving: splitSaving,
                    conflict: splitConflict,
                    hasNotes,
                    onMode: setSplitMode,
                    onDraft: (value) => {
                      setSplitDraft(value);
                      setSplitDirty(value !== (splitNote?.content ?? ''));
                    },
                    onSave: (force) => void saveSplit(force),
                    onReload: () => {
                      if (currentId && splitPath) void loadSplit(currentId, splitPath);
                    },
                    onWiki: openWikiInSplit,
                    onOpenNote: openInSplit,
                    onHistory: () => {
                      setHistoryPath(splitPath);
                      setHistoryOpen(true);
                    },
                    onCreate: () => setCreateDialog({ kind: 'note', dir: activeDir }),
                    onAttach: attachSplitFile,
                    wikiTargets,
                    wikiExists,
                    spellcheck: userSettings?.editor.spellcheck ?? true,
                    wikiAutocomplete: userSettings?.editor.wikiAutocomplete ?? true,
                    savedAt: splitLastSavedAt,
                    draftSavedAt: splitDraftSavedAt,
                    recoveredDraft: splitRecoveredDraft,
                    onRestoreDraft: restoreSplitDraft,
                    onDiscardDraft: discardSplitDraft,
                    onRevert: revertSplit,
                    onRevealPath: revealInTree,
                    jumpLine: null,
                    onJumpHandled: () => undefined,
                    onCopyLink: () => {
                      const slug = currentWorkspace?.slug;
                      if (!splitNote || !slug) return;
                      const url = `${window.location.origin}/o/${slug}/${activeVault.id}/n/${encodePath(splitNote.path)}`;
                      void navigator.clipboard.writeText(url).then(
                        () => setToast('Ссылка скопирована'),
                        () => setError('Не удалось скопировать ссылку'),
                      );
                    },
                    onSplit: () => closeSplit(),
                    splitActive: true,
                    panelOpen,
                    onTogglePanel: () => {
                      if (splitOpen) setSplitOpen(false);
                      setPanelOpen((value) => !value);
                    },
                  }
                : null
            }
            context={
              panelOpen && !splitOpen
                ? {
                    vaultId: activeVault.id,
                    notePath: activePath,
                    note,
                    content: dirty ? draft : (note?.content ?? ''),
                    mode,
                    onOpenNote: openNote,
                    onClose: () => setPanelOpen(false),
                    onResizeStart: startResize('panel'),
                    onResizeReset: () => setPanelWidth(300),
                  }
                : null
            }
          />
          </>
          )}

          {mainView === 'home' && (
            <KnowledgeHome
              vaultName={activeVault.name}
              pages={pages}
              collections={collections}
              loading={pagesLoading}
              onOpen={openNote}
              favorites={favoritePages}
              onFavorites={() => setMainView('favorites')}
              onAllPages={() => {
                setPageFolder('');
                setMainView('all');
              }}
              onCreate={() => setCreateDialog({ kind: 'note', dir: activeDir })}
              onCollection={(folder) => {
                setPageFolder(folder);
                setMainView('all');
              }}
            />
          )}

          {mainView === 'all' && (
            <AllPagesPage
              pages={pages}
              folders={collections.map((collection) => collection.path)}
              loading={pagesLoading}
              folder={pageFolder}
              onFolder={setPageFolder}
              onOpen={openNote}
              onCreate={() => setCreateDialog({ kind: 'note', dir: activeDir })}
            />
          )}

          {mainView === 'favorites' && (
            <FavoritesPage
              pages={pages}
              favorites={favorites}
              onOpen={openNote}
              onRemove={toggleFavorite}
            />
          )}

          {mainView === 'search' && (
            <SearchPage
              vaultId={activeVault.id}
              vaultName={activeVault.name}
              workspaceId={activeVault.workspaceId}
              folders={collections.map((collection) => collection.path)}
              query={searchQuery}
              onQueryChange={(value) => {
                setSearchQuery(value);
                navigate({ kind: 'search', query: value }, { replace: true });
              }}
              onOpen={openSearchResult}
            />
          )}

          {mainView === 'health' && (
            <HealthPage
              health={health}
              loading={healthLoading}
              onOpen={openNote}
              onCreate={createFromWiki}
              onRefresh={() => {
                if (currentId) void loadHealth(currentId);
              }}
            />
          )}

          {mainView === 'activity' && (
            <ActivityPage
              commits={activity}
              loading={activityLoading}
              onOpen={openNote}
              onRefresh={() => {
                if (currentId) void loadActivity(currentId);
              }}
              onOpenHistory={() => {
                setHistoryPath(null);
                setHistoryOpen(true);
              }}
            />
          )}
            </>
          )}
        </main>
      </div>

      <WorkspaceStatusBar
        branch={status?.branch ?? activeVault.defaultBranch}
        syncState={syncState}
        syncLabel={syncLabel}
        notesCount={activeVault.notesCount}
        hasNote={Boolean(note)}
        words={words}
        busy={busy}
      />

      <WorkspaceTeamDialogs
        connectOpen={connectOpen}
        workspaceId={workspaceId}
        onCloseConnect={() => setConnectOpen(false)}
        onConnected={handleConnected}
        createWorkspaceOpen={createWorkspaceOpen}
        onCloseCreateWorkspace={() => setCreateWorkspaceOpen(false)}
        onWorkspaceCreated={handleWorkspaceCreated}
        organizationsOpen={organizationsOpen}
        workspaces={workspaces}
        onCloseOrganizations={() => setOrganizationsOpen(false)}
        onSwitchWorkspace={(id) => {
          setOrganizationsOpen(false);
          switchWorkspace(id);
        }}
        onAdminWorkspace={(workspace) => {
          setOrganizationsOpen(false);
          openOrganizationAdmin(workspace);
        }}
        onCreateOrganization={() => {
          setOrganizationsOpen(false);
          setCreateWorkspaceOpen(true);
        }}
      />
      <WorkspaceEditDialogs
        copySource={copySource}
        organizations={organizationWorkspaces}
        onCloseCopy={() => setCopySource(null)}
        onCopied={(result) => {
          setCopySource(null);
          if ('files' in result) {
            setToast(
              result.attachments > 0
                ? `Папка скопирована · ${result.files} ${pluralRu(result.files, 'файл', 'файла', 'файлов')} и ${result.attachments} ${pluralRu(result.attachments, 'вложение', 'вложения', 'вложений')}`
                : `Папка скопирована · ${result.files} ${pluralRu(result.files, 'файл', 'файла', 'файлов')}`,
            );
          } else {
            setToast(
              result.copiedAttachments > 0
                ? `Заметка скопирована · ${result.copiedAttachments} вложений`
                : `Заметка скопирована в ${TERMS.organizationAccusative}`,
            );
          }
        }}
        createDialog={createDialog}
        onCloseCreate={() => setCreateDialog(null)}
        onCreateEntry={createEntry}
        renameTarget={renameTarget}
        onCloseRename={() => setRenameTarget(null)}
        onRename={renameEntry}
        onPreviewRename={previewRename}
        moveRequest={moveRequest}
        vaultId={currentId}
        onCloseMove={() => setMoveRequest(null)}
        onConfirmMove={performMove}
        onDontAskMove={disableMoveConfirm}
        deleteTarget={deleteTarget}
        deleteIsDir={findTreeNode(tree, deleteTarget ?? '')?.type === 'dir'}
        onCloseDelete={() => setDeleteTarget(null)}
        onDelete={removeEntry}
        closeRequest={closeRequest}
        saving={busy === 'save'}
        onCancelClose={() => setCloseRequest(null)}
        onSaveClose={async () => {
          const ok = await save();
          if (!ok || !closeRequest) return;
          const path = closeRequest;
          setCloseRequest(null);
          closeTab(path, true);
        }}
        onDiscardClose={() => {
          flushDraft();
          if (closeRequest) {
            const path = closeRequest;
            setCloseRequest(null);
            closeTab(path, true);
          }
        }}
        splitCloseOpen={splitCloseOpen}
        onCloseSplitClose={() => setSplitCloseOpen(false)}
        onConfirmSplitClose={() => closeSplit(true)}
        revertOpen={revertOpen}
        onCloseRevert={() => setRevertOpen(false)}
        onConfirmRevert={() => {
          revertDraft();
          setRevertOpen(false);
        }}
      />
      <WorkspaceOverlays
        historyOpen={historyOpen}
        vaultId={activeVault.id}
        historyPath={historyPath}
        onCloseHistory={() => {
          setHistoryOpen(false);
          setHistoryPath(null);
        }}
        onRestored={(path) => void handleRestored(path)}
        settingsOpen={settingsOpen}
        userName={displayName}
        userEmail={session.user.email}
        onCloseSettings={() => setSettingsOpen(false)}
        onPreviewSettings={setUserSettings}
        onSettingsSaved={(saved, name) => {
          setUserSettings(saved);
          setDisplayName(name);
          setToast('Настройки сохранены');
        }}
        vaultSettingsOpen={vaultSettingsOpen}
        vault={activeVault}
        onCloseVaultSettings={() => setVaultSettingsOpen(false)}
        onVaultRenamed={(name) => {
          setVaults((previous) =>
            previous.map((vault) => (vault.id === activeVault.id ? { ...vault, name } : vault)),
          );
        }}
        onVaultSettingsSaved={(value) => {
          setNotesOnly(value.notesOnlyDefault);
          localStorage.setItem('vault.notesOnly', value.notesOnlyDefault ? '1' : '0');
          setToast(`Настройки ${TERMS.repositoryGenitive} сохранены`);
        }}
        onVaultDeleted={() => {
          const remaining = vaults.filter((vault) => vault.id !== activeVault.id);
          setVaults(remaining);
          setVaultSettingsOpen(false);
          setCurrentId(remaining[0]?.id ?? null);
          setToast(`${TERMS.repository} удалён`);
        }}
        onRemoteDisconnected={() => {
          if (!currentId) return;
          void api.vault(currentId).then((info) => {
            setVaults((previous) =>
              previous.map((vault) => (vault.id === currentId ? info.vault : vault)),
            );
            setToast('Remote отключён, коммиты остались локально');
          });
        }}
        onSync={() => sync()}
        focusMode={focusMode}
        onExitFocus={() => setFocusMode(false)}
        toast={toast}
        toastsEnabled={userSettings?.notifications.toasts ?? true}
        onCloseToast={() => setToast(null)}
      />
    </div>
  );
}
