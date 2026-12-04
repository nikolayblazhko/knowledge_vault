import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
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
  RouteIcon,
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
  InstructionSummary,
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
import { clearDraft, readDraft, writeDraft, type StoredDraft } from '../drafts';
import { readTabs, writeTabs } from '../tabs';
import { ConnectDialog } from './ConnectDialog';
import { CreateWorkspaceDialog } from './CreateWorkspaceDialog';
import { WorkspaceMembersDialog } from './WorkspaceMembersDialog';
import { UnsavedCloseDialog } from './UnsavedCloseDialog';
import { CreateNoteDialog } from './CreateNoteDialog';
import { RenameDialog } from './RenameDialog';
import { KnowledgeHome, type CollectionSummary } from './KnowledgeHome';
import { AllPagesPage } from './AllPagesPage';
import { HealthPage } from './HealthPage';
import { ActivityPage } from './ActivityPage';
import { SearchPage } from './SearchPage';
import { FavoritesPage } from './FavoritesPage';
import { InstructionsPage } from './InstructionsPage';
import { InstructionBuilderDialog } from './InstructionBuilderDialog';
import { readFavorites, writeFavorites } from '../favorites';
import {
  convertToInstruction,
  instructionSkeleton,
  updateInstructionContent,
} from '../routeTemplate';
import { PathPreviewDialog } from './PathPreviewDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { ContextPanel } from './ContextPanel';
import { HistoryPanel } from './HistoryPanel';
import { NoteView, type ViewMode } from './NoteView';
import { WorkspaceEmpty } from './WorkspaceEmpty';
import { OrganizationsDialog } from './OrganizationsDialog';
import { CopyNoteDialog } from './CopyNoteDialog';
import { SystemAdminDialog } from './SystemAdminDialog';
import { SearchBox } from './SearchBox';
import { SettingsDialog } from './SettingsDialog';
import { VaultSettingsDialog } from './VaultSettingsDialog';
import { Sidebar } from './Sidebar';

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

function tabDropTarget(
  clientX: number,
  container: HTMLElement,
): { path: string; side: 'before' | 'after' } | null {
  const elements = Array.from(container.querySelectorAll<HTMLElement>('.tab'));
  if (elements.length === 0) return null;

  for (const element of elements) {
    const path = element.dataset.tabPath;
    if (!path) continue;
    const rect = element.getBoundingClientRect();
    if (clientX < rect.left + rect.width / 2) {
      return { path, side: 'before' };
    }
  }

  const last = elements[elements.length - 1];
  const path = last?.dataset.tabPath;
  return path ? { path, side: 'after' } : null;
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
  onLogout,
}: {
  session: AuthSession;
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
  const [copySource, setCopySource] = useState<{
    vaultId: string;
    path: string;
    title: string;
    kind: 'note' | 'folder';
  } | null>(null);

  const [tree, setTree] = useState<TreeNode[]>([]);
  const [treeLoading, setTreeLoading] = useState(false);
  const [openDirs, setOpenDirs] = useState<Set<string>>(new Set());
  const treeLoadedRef = useRef<string | null>(null);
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
  const [tabMenu, setTabMenu] = useState<{ path: string; x: number; y: number } | null>(null);
  const [revealedPath, setRevealedPath] = useState<string | null>(null);
  const [jumpLine, setJumpLine] = useState<number | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    Math.min(420, Math.max(200, Number(localStorage.getItem('vault.sidebarWidth')) || 264)),
  );
  const [panelWidth, setPanelWidth] = useState(() =>
    Math.min(520, Math.max(240, Number(localStorage.getItem('vault.panelWidth')) || 300)),
  );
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
    'home' | 'all' | 'instructions' | 'favorites' | 'search' | 'health' | 'activity' | 'note'
  >('home');
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [pagesLoading, setPagesLoading] = useState(false);
  const [pageFolder, setPageFolder] = useState('');
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [activity, setActivity] = useState<ActivityCommit[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [instructionBuilderOpen, setInstructionBuilderOpen] = useState(false);
  const [instructionEditor, setInstructionEditor] = useState<{
    summary: InstructionSummary;
    content: string;
    blobSha: string;
  } | null>(null);
  const [instructions, setInstructions] = useState<InstructionSummary[]>([]);
  const [instructionsLoading, setInstructionsLoading] = useState(false);

  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [moveRequest, setMoveRequest] = useState<{ from: string; to: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [vaultSettingsOpen, setVaultSettingsOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(() => {
    const stored = localStorage.getItem('vault.panelOpen');
    if (stored === null) return window.innerWidth > 900;
    return stored === '1';
  });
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
    } catch (err) {
      setError(describeError(err));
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
    if (!workspaceId) {
      setVaults([]);
      setLoadingVaults(false);
      return;
    }

    let cancelled = false;
    setLoadingVaults(true);
    setVaults([]);
    setCurrentId(null);
    (async () => {
      try {
        const response = await api.vaults(workspaceId);
        if (cancelled) return;
        setVaults(response.vaults);
        const stored = localStorage.getItem(LAST_VAULT);
        const next = response.vaults.find((vault) => vault.id === stored) ?? response.vaults[0];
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
    treeLoadedRef.current = null;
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
        treeLoadedRef.current = currentId;
        setStatus(info.status);
        if (vaultSettings) {
          setNotesOnly(vaultSettings.settings.notesOnlyDefault);
        }
        setVaults((previous) =>
          previous.map((vault) => (vault.id === currentId ? info.vault : vault)),
        );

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
          return;
        }

        const stored = localStorage.getItem(lastNoteKey(currentId));
        const candidate =
          stored && pathExists(treeResponse.tree, stored) ? stored : null;

        tabsVaultRef.current = currentId;
        if (candidate) {
          await loadNote(currentId, candidate);
          setMainView('note');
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

  const loadInstructions = useCallback(async (vaultId: string) => {
    setInstructionsLoading(true);
    try {
      const response = await api.instructions(vaultId);
      setInstructions(response.instructions);
    } catch (err) {
      setInstructions([]);
      setError(describeError(err));
    } finally {
      setInstructionsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!currentId) {
      setPages([]);
      return;
    }
    void loadPages(currentId);
  }, [currentId, mainView, loadPages]);

  useEffect(() => {
    setFavorites(currentId ? readFavorites(currentId) : []);
  }, [currentId]);

  const disableMoveConfirm = useCallback(() => {
    setUserSettings((current) =>
      current ? { ...current, editor: { ...current.editor, confirmMove: false } } : current,
    );
    void api.saveSettings({ editor: { confirmMove: false } }).catch(() => undefined);
  }, []);

  const toggleFavorite = useCallback(
    (path: string) => {
      if (!currentId) return;
      setFavorites((previous) => {
        const next = previous.includes(path)
          ? previous.filter((item) => item !== path)
          : [...previous, path];
        writeFavorites(currentId, next);
        return next;
      });
    },
    [currentId],
  );

  useEffect(() => {
    if (!currentId) return;
    if (mainView === 'health') void loadHealth(currentId);
    if (mainView === 'activity') void loadActivity(currentId);
    void loadInstructions(currentId);
  }, [currentId, mainView, loadHealth, loadActivity, loadInstructions]);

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

  const instructionInitialSteps = useMemo<PageSummary[]>(() => {
    if (!instructionEditor) return [];
    return instructionEditor.summary.steps.map((step) => {
      const page = pages.find((item) => item.path === step.path);
      return (
        page ?? {
          path: step.path,
          title: step.title,
          updatedAt: '',
          words: 0,
          type: null,
        }
      );
    });
  }, [instructionEditor, pages]);

  const activeInstruction = useMemo(
    () => instructions.find((instruction) => instruction.path === activePath) ?? null,
    [instructions, activePath],
  );

  const instructionNav = useMemo(() => {
    if (!activePath) return null;
    for (const instruction of instructions) {
      const index = instruction.steps.findIndex((step) => step.path === activePath);
      if (index < 0) continue;
      const previous = instruction.steps[index - 1];
      const next = instruction.steps[index + 1];
      return {
        title: instruction.title,
        previous: previous
          ? { path: previous.path, title: previous.label || previous.title }
          : null,
        next: next ? { path: next.path, title: next.label || next.title } : null,
      };
    }
    return null;
  }, [instructions, activePath]);

  const noteInstructions = useMemo(() => {
    if (!activePath) return [];
    return instructions
      .filter((instruction) => instruction.steps.some((step) => step.path === activePath))
      .map((instruction) => ({ path: instruction.path, title: instruction.title }));
  }, [instructions, activePath]);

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
    if (!currentId || treeLoadedRef.current !== currentId) return;
    try {
      localStorage.setItem(openDirsKey(currentId), JSON.stringify([...openDirs]));
    } catch {
      // Storage can be full or disabled; the tree still works for this session.
    }
  }, [currentId, openDirs]);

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

  useEffect(() => {
    if (!currentId || tabsVaultRef.current !== currentId) return;
    writeTabs(currentId, tabs.map((tab) => tab.path), activePath);
  }, [currentId, tabs, activePath]);

  useEffect(() => {
    if (!tabMenu) return;
    const close = () => setTabMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTabMenu(null);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [tabMenu]);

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

  const openNote = useCallback(
    (notePath: string, line?: number) => {
      if (!currentId) return;
      if (!/\.md$/i.test(notePath)) {
        window.open(
          `/api/vaults/${currentId}/raw?path=${encodeURIComponent(notePath)}`,
          '_blank',
          'noopener',
        );
        return;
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
    [currentId, dirty, note, flushDraft, loadNote],
  );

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

  const makeCurrentInstruction = useCallback(() => {
    if (!note) return;
    const converted = convertToInstruction(draft, note.title);
    if (converted.error) {
      setToast(converted.error);
      return;
    }
    if (!converted.changed) {
      setToast('Страница уже размечена как инструкция');
      return;
    }
    changeDraft(converted.content);
    setMode('live');
    setToast('Каркас инструкции добавлен — замените ссылки на нужные страницы');
  }, [note, draft, changeDraft]);

  const openInstructionEditor = useCallback(
    async (instruction: InstructionSummary) => {
      if (!currentId) return;
      if (dirty && activePath === instruction.path) {
        setToast('Сначала сохраните изменения в открытой странице');
        return;
      }
      try {
        const response = await api.note(currentId, instruction.path);
        setInstructionEditor({
          summary: instruction,
          content: response.note.content,
          blobSha: response.note.blobSha,
        });
        setInstructionBuilderOpen(true);
      } catch (err) {
        setError(describeError(err));
      }
    },
    [currentId, dirty, activePath],
  );

  const editActiveInstruction = useCallback(() => {
    if (activeInstruction) void openInstructionEditor(activeInstruction);
    else setToast('Не удалось загрузить шаги инструкции');
  }, [activeInstruction, openInstructionEditor]);

  const createInstruction = useCallback(
    async (title: string, description: string, steps: PageSummary[]) => {
      if (!currentId) throw new Error('Vault не выбран');
      if (instructionEditor) {
        const next = updateInstructionContent(instructionEditor.content, description, steps);
        await api.saveNote(
          currentId,
          instructionEditor.summary.path,
          next,
          instructionEditor.blobSha,
        );
        await refreshTree(currentId);
        if (activePath === instructionEditor.summary.path) {
          await loadNote(currentId, instructionEditor.summary.path);
        }
        void loadPages(currentId);
        void loadInstructions(currentId);
        setToast('Инструкция обновлена');
        return;
      }
      const body = instructionSkeleton(title, description, steps);
      const result = await api.createNote(currentId, title, selectedDir || undefined, body);
      setVaults((previous) =>
        previous.map((vault) =>
          vault.id === currentId ? { ...vault, syncState: result.syncState } : vault,
        ),
      );
      await refreshTree(currentId);
      await loadNote(currentId, result.note.path);
      setMainView('note');
      void loadPages(currentId);
      void loadInstructions(currentId);
      setToast('Инструкция создана — добавьте шаги и ссылки');
    },
    [
      currentId,
      selectedDir,
      refreshTree,
      loadNote,
      loadPages,
      loadInstructions,
      instructionEditor,
      activePath,
    ],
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
      if (!currentId || !createDialog) throw new Error('Vault не выбран');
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
        void loadInstructions(currentId);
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
    [currentId, createDialog, refreshTree, loadNote, loadPages, loadInstructions],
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
    },
    [workspaceId, flushDraft],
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
      setToast('Организация удалена');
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
      setToast(`Организация «${workspace.name}» создана`);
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
        ? `Репозиторий подключён · ${vault.notesCount} ${pluralNotes(vault.notesCount)}`
        : 'Репозиторий подключён · пока пустой',
    );
  }, []);

  const switchVault = useCallback(
    (nextId: string) => {
      if (nextId === currentId) return;
      flushDraft();
      localStorage.setItem(LAST_VAULT, nextId);
      setCurrentId(nextId);
    },
    [currentId, flushDraft],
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
      setTabMenu(null);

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
        <WorkspaceEmpty
          user={session.user}
          workspaces={workspaces}
          workspaceId={workspaceId}
          onSwitchWorkspace={switchWorkspace}
          onCreateWorkspace={() => setCreateWorkspaceOpen(true)}
          onOrganizations={() => setOrganizationsOpen(true)}
          onAdmin={(workspace) => setMembersWorkspace(workspace)}
          onConnect={() => setConnectOpen(true)}
          onSystemAdmin={session.user.isSystemAdmin ? () => setSystemAdminOpen(true) : undefined}
          onLogout={() => void onLogout()}
        />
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
              setMembersWorkspace(workspace);
            }}
            onCreate={() => {
              setOrganizationsOpen(false);
              setCreateWorkspaceOpen(true);
            }}
          />
        )}
        {membersWorkspace && (
          <WorkspaceMembersDialog
            workspace={membersWorkspace}
            currentUserId={session.user.id}
            onClose={() => setMembersWorkspace(null)}
            onDeleted={handleWorkspaceDeleted}
          />
        )}
        {systemAdminOpen && (
          <SystemAdminDialog
            currentUserId={session.user.id}
            onClose={() => setSystemAdminOpen(false)}
            onCreateOrganization={() => {
              setSystemAdminOpen(false);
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
        <span>Выбор vault…</span>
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
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">V</span>
          <span className="brand-name">Vault</span>
        </div>

        <button
          className="icon-btn mobile-nav-toggle"
          onClick={() => setMobileNavOpen((value) => !value)}
          aria-label="Файлы"
          aria-expanded={mobileNavOpen}
        >
          <MenuIcon />
        </button>

        <div className="workspace-switcher">
          <select
            className="workspace-select"
            value={workspaceId}
            onChange={(event) => switchWorkspace(event.target.value)}
            aria-label="Организация или личное пространство"
          >
            {workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.kind === 'organization' ? workspace.name : 'Личное пространство'}
              </option>
            ))}
          </select>
          <button
            className="icon-btn"
            onClick={() => setCreateWorkspaceOpen(true)}
            title="Создать организацию"
            aria-label="Создать организацию"
          >
            <PlusIcon />
          </button>
          {currentWorkspace?.kind === 'organization' &&
            (currentWorkspace.role === 'owner' || currentWorkspace.role === 'admin') && (
              <button
                className="icon-btn"
                onClick={() => setMembersWorkspace(currentWorkspace)}
                title="Администрирование организации"
                aria-label="Администрирование организации"
              >
                <GearIcon />
              </button>
            )}
        </div>

        <div className="vault-switcher">
          <select
            className="vault-select"
            value={activeVault.id}
            onChange={(event) => switchVault(event.target.value)}
            aria-label="Vault"
          >
            {vaults.map((vault) => (
              <option key={vault.id} value={vault.id}>
                {vault.name}
              </option>
            ))}
          </select>
          <button
            className="icon-btn"
            onClick={() => setConnectOpen(true)}
            title="Подключить репозиторий"
          >
            <PlusIcon />
          </button>
        </div>

        <span className="branch-chip" title="Текущая ветка">
          <BranchIcon />
          <span>{status?.branch ?? activeVault.defaultBranch}</span>
          {status && (status.ahead > 0 || status.behind > 0) && (
            <em>
              ↑{status.ahead} ↓{status.behind}
            </em>
          )}
        </span>

        <SearchBox
          vaultId={activeVault.id}
          notes={searchNotes}
          notesOnly={notesOnly}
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
        />

        <button
          className="icon-btn"
          onClick={() => void sync()}
          disabled={busy === 'sync'}
          title="Синхронизировать с remote"
        >
          {busy === 'sync' ? <IconSpinner className="spin" /> : <RefreshIcon />}
        </button>
        <button
          className="icon-btn"
          onClick={() => {
            setHistoryPath(null);
            setHistoryOpen(true);
          }}
          title="История коммитов"
        >
          <HistoryIcon />
        </button>

        <div className="user-menu">
          <button
            className="avatar"
            onClick={() => setMenuOpen((value) => !value)}
            title={session.user.email}
          >
            {initials(displayName)}
          </button>
          {menuOpen && (
            <>
              <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />
              <div className="menu">
                <div className="menu-user">
                  <span className="menu-avatar">{initials(displayName)}</span>
                  <span className="menu-user-text">
                    <b>{displayName}</b>
                    <span>{session.user.email}</span>
                    {session.user.isSystemAdmin && (
                      <em className="menu-role">Системный администратор</em>
                    )}
                  </span>
                </div>
                <div className="menu-sep" />
                <button
                  className="menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    setSettingsOpen(true);
                  }}
                >
                  <GearIcon />
                  Настройки профиля
                </button>
                <div className="menu-sep" />
                <button
                  className="menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    setOrganizationsOpen(true);
                  }}
                >
                  <MenuIcon />
                  Пространства и организации
                </button>
                {session.user.isSystemAdmin && (
                  <button
                    className="menu-item menu-admin"
                    onClick={() => {
                      setMenuOpen(false);
                      setSystemAdminOpen(true);
                    }}
                  >
                    <GearIcon />
                    Администрирование системы
                  </button>
                )}
                <div className="menu-sep" />
                <button
                  className="menu-item menu-danger"
                  onClick={() => {
                    setMenuOpen(false);
                    void onLogout();
                  }}
                >
                  <LogOutIcon />
                  Выйти
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      {mobileNavOpen && (
        <div className="mobile-scrim" onClick={() => setMobileNavOpen(false)} />
      )}

      <div className="shell">
        <nav className="ribbon" aria-label="Навигация по базе знаний">
          <button
            className={mainView === 'home' ? 'icon-btn ribbon-nav active' : 'icon-btn ribbon-nav'}
            onClick={() => setMainView('home')}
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
            className={mainView === 'instructions' ? 'icon-btn ribbon-nav active' : 'icon-btn ribbon-nav'}
            onClick={() => setMainView('instructions')}
            title="Инструкции"
            aria-label="Инструкции"
          >
            <RouteIcon />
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
            onClick={() => setMainView('search')}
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
            title="Подключить репозиторий"
            aria-label="Подключить репозиторий"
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
          onOpenHome={() => {
            setMainView('home');
            setPageFolder('');
          }}
          onOpenAll={() => {
            setMainView('all');
            setPageFolder('');
          }}
          onOpenInstructions={() => setMainView('instructions')}
          onOpenFavorites={() => setMainView('favorites')}
          favoritesCount={favorites.length}
          onOpenSearch={() => setMainView('search')}
          onOpenHealth={() => setMainView('health')}
          onOpenActivity={() => setMainView('activity')}
          onOpen={(path) => {
            setMobileNavOpen(false);
            openNote(path);
          }}
        />

        <main className={panelOpen ? 'workspace has-panel' : 'workspace'}>
          {mainView === 'note' && (
          <>
          {tabs.length > 1 && (
          <div
            className="tabs"
            role="tablist"
            aria-label="Открытые заметки"
            onDragOver={(event) => {
              if (!dragTab) return;
              if ((event.target as HTMLElement).closest('.tab')) return;
              event.preventDefault();
              const target = tabDropTarget(event.clientX, event.currentTarget);
              if (target) setDropTarget(target);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                setDropTarget(null);
              }
            }}
            onDrop={(event) => {
              if (!dragTab) return;
              if ((event.target as HTMLElement).closest('.tab')) return;
              event.preventDefault();
              const target = tabDropTarget(event.clientX, event.currentTarget);
              if (target) reorderTabs(dragTab, target.path, target.side);
              setDragTab(null);
              setDropTarget(null);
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
                onClick={() => openNote(tab.path)}
                onAuxClick={(event) => {
                  if (event.button === 1) {
                    event.preventDefault();
                    closeTab(tab.path);
                  }
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setTabMenu({
                    path: tab.path,
                    x: Math.min(event.clientX, window.innerWidth - 230),
                    y: Math.min(event.clientY, window.innerHeight - 190),
                  });
                }}
                draggable
                onDragStart={(event) => {
                  const snapshot = new Map<string, DOMRect>();
                  for (const [path, element] of tabElementsRef.current) {
                    snapshot.set(path, element.getBoundingClientRect());
                  }
                  flipSnapshotRef.current = snapshot;
                  setDragTab(tab.path);
                  event.dataTransfer.setData('text/plain', tab.path);
                  event.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(event) => {
                  if (!dragTab || dragTab === tab.path) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const rect = event.currentTarget.getBoundingClientRect();
                  const side =
                    event.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
                  setDropTarget({ path: tab.path, side });
                }}
                onDragLeave={(event) => {
                  if (event.currentTarget.contains(event.relatedTarget as Node)) return;
                  setDropTarget((current) =>
                    current?.path === tab.path ? null : current,
                  );
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  if (!dragTab || dragTab === tab.path) {
                    flipSnapshotRef.current = null;
                    setDragTab(null);
                    setDropTarget(null);
                    return;
                  }
                  const rect = event.currentTarget.getBoundingClientRect();
                  const side =
                    event.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
                  reorderTabs(dragTab, tab.path, side);
                  setDragTab(null);
                  setDropTarget(null);
                }}
                onDragEnd={() => {
                  setDragTab(null);
                  setDropTarget(null);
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
                    closeTab(tab.path);
                  }}
                  aria-label="Закрыть вкладку"
                >
                  <XIcon width={12} height={12} />
                </button>
              </div>
            ))}
          </div>
          )}

          <div className={splitOpen ? 'workspace-body split-open' : 'workspace-body'}>
            <div className={splitOpen ? 'editor-pane split-pane' : 'editor-pane'}>
              {error && (
                <div className="banner error">
                  <AlertIcon />
                  <span className="grow">{error}</span>
                  <button className="icon-btn" onClick={() => setError(null)} aria-label="Скрыть">
                    <XIcon />
                  </button>
                </div>
              )}

              <NoteView
                vaultId={activeVault.id}
                note={note}
                mode={mode}
                draft={draft}
                dirty={dirty}
                saving={busy === 'save'}
                conflict={conflict}
                hasNotes={hasNotes}
                onMode={setMode}
                onDraft={changeDraft}
                onSave={(force) => void save(force)}
                onReload={() => {
                  if (currentId && note) void loadNote(currentId, note.path);
                }}
                onWiki={openWiki}
                onOpenNote={openNote}
                onHistory={() => {
                  setHistoryPath(activePath);
                  setHistoryOpen(true);
                }}
                onCreate={() => setCreateDialog({ kind: 'note', dir: activeDir })}
                onAttach={attachFile}
                wikiTargets={wikiTargets}
                wikiExists={wikiExists}
                spellcheck={userSettings?.editor.spellcheck ?? true}
                wikiAutocomplete={userSettings?.editor.wikiAutocomplete ?? true}
                savedAt={lastSavedAt}
                draftSavedAt={draftSavedAt}
                draftSaving={draftSaving}
                recoveredDraft={recoveredDraft}
                onRestoreDraft={restoreDraft}
                onDiscardDraft={discardRecoveredDraft}
                onRevert={() => setRevertOpen(true)}
                onRevealPath={revealInTree}
                onCopyToOrganization={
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
                    : undefined
                }
                jumpLine={jumpLine}
                onJumpHandled={() => setJumpLine(null)}
                onSplit={toggleSplit}
                splitActive={splitOpen}
                panelOpen={panelOpen}
                onTogglePanel={() => {
                  if (splitOpen) setSplitOpen(false);
                  setPanelOpen((value) => !value);
                }}
                saveError={saveError}
                onRetrySave={() => void save()}
                onClose={() => {
                  if (activePath) closeTab(activePath);
                }}
                previousPage={previousPage}
                nextPage={nextPage}
                favorite={note ? favorites.includes(note.path) : false}
                onToggleFavorite={() => {
                  if (note) toggleFavorite(note.path);
                }}
                onMakeInstruction={makeCurrentInstruction}
                onEditInstruction={editActiveInstruction}
                instructionNav={instructionNav}
              />
            </div>

            {splitOpen && (
              <div
                className="editor-pane split-pane split-secondary"
                onKeyDownCapture={(event) => {
                  const mod = event.metaKey || event.ctrlKey;
                  if (mod && event.key.toLowerCase() === 's') {
                    event.preventDefault();
                    event.stopPropagation();
                    void saveSplit();
                  }
                }}
              >
                <NoteView
                  vaultId={activeVault.id}
                  note={splitNote}
                  mode={splitMode}
                  draft={splitDraft}
                  dirty={splitDirty}
                  saving={splitSaving}
                  conflict={splitConflict}
                  hasNotes={hasNotes}
                  onMode={setSplitMode}
                  onDraft={(value) => {
                    setSplitDraft(value);
                    setSplitDirty(value !== (splitNote?.content ?? ''));
                  }}
                  onSave={(force) => void saveSplit(force)}
                  onReload={() => {
                    if (currentId && splitPath) void loadSplit(currentId, splitPath);
                  }}
                  onWiki={openWikiInSplit}
                  onOpenNote={openInSplit}
                  onHistory={() => {
                    setHistoryPath(splitPath);
                    setHistoryOpen(true);
                  }}
                  onCreate={() => setCreateDialog({ kind: 'note', dir: activeDir })}
                  onAttach={attachSplitFile}
                  wikiTargets={wikiTargets}
                  wikiExists={wikiExists}
                  spellcheck={userSettings?.editor.spellcheck ?? true}
                  wikiAutocomplete={userSettings?.editor.wikiAutocomplete ?? true}
                    savedAt={splitLastSavedAt}
                  draftSavedAt={splitDraftSavedAt}
                  recoveredDraft={splitRecoveredDraft}
                  onRestoreDraft={restoreSplitDraft}
                  onDiscardDraft={discardSplitDraft}
                  onRevert={revertSplit}
                  onRevealPath={revealInTree}
                  jumpLine={null}
                  onJumpHandled={() => undefined}
                  onSplit={() => closeSplit()}
                  splitActive
                  panelOpen={panelOpen}
                  onTogglePanel={() => {
                    if (splitOpen) setSplitOpen(false);
                    setPanelOpen((value) => !value);
                  }}
                />
              </div>
            )}

            {panelOpen && !splitOpen && (
              <ContextPanel
                vaultId={activeVault.id}
                notePath={activePath}
                note={note}
                content={dirty ? draft : (note?.content ?? '')}
                mode={mode}
                onOpenNote={openNote}
                instructions={noteInstructions}
                onClose={() => setPanelOpen(false)}
                onResizeStart={startResize('panel')}
                onResizeReset={() => setPanelWidth(300)}
              />
            )}
          </div>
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

          {mainView === 'instructions' && (
            <InstructionsPage
              instructions={instructions}
              loading={instructionsLoading}
              onOpenPage={openNote}
              onEdit={(instruction) => void openInstructionEditor(instruction)}
              onCreate={() => {
                setInstructionEditor(null);
                setInstructionBuilderOpen(true);
              }}
              onRefresh={() => {
                if (currentId) void loadInstructions(currentId);
              }}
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
              folders={collections.map((collection) => collection.path)}
              onOpen={openNote}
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
        </main>
      </div>

      <footer className="statusbar">
        <div className="sb-left">
          <span className="sb-item">
            <BranchIcon />
            {status?.branch ?? activeVault.defaultBranch}
          </span>
          <span className="sb-sep" />
          <span className="sb-item">
            <span className={`state-dot ${syncState}`} />
            {syncLabel}
          </span>
          <span className="sb-sep" />
          <span className="sb-item">
            {activeVault.notesCount} {pluralNotes(activeVault.notesCount)}
          </span>
        </div>
        <div className="sb-right">
          {note && (
            <>
              <span className="sb-item">{words} слов</span>
              <span className="sb-sep" />
            </>
          )}
          <span className="sb-item">Markdown</span>
          {busy && (
            <>
              <span className="sb-sep" />
              <span className="sb-item">
                <IconSpinner className="spin" />
                {busy === 'save'
                  ? 'Сохраняю'
                  : busy === 'sync'
                    ? 'Синхронизирую'
                    : 'Загружаю'}
              </span>
            </>
          )}
        </div>
      </footer>

      {historyOpen && (
        <HistoryPanel
          vaultId={activeVault.id}
          notePath={historyPath}
          onClose={() => {
            setHistoryOpen(false);
            setHistoryPath(null);
          }}
          onRestored={(path) => void handleRestored(path)}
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
            setMembersWorkspace(workspace);
          }}
          onCreate={() => {
            setOrganizationsOpen(false);
            setCreateWorkspaceOpen(true);
          }}
        />
      )}
      {membersWorkspace && (
        <WorkspaceMembersDialog
          workspace={membersWorkspace}
          currentUserId={session.user.id}
          onClose={() => setMembersWorkspace(null)}
          onDeleted={handleWorkspaceDeleted}
        />
      )}
      {systemAdminOpen && (
        <SystemAdminDialog
          currentUserId={session.user.id}
          onClose={() => setSystemAdminOpen(false)}
          onCreateOrganization={() => {
            setSystemAdminOpen(false);
            setCreateWorkspaceOpen(true);
          }}
        />
      )}
      {copySource && (
        <CopyNoteDialog
          sourceVaultId={copySource.vaultId}
          sourcePath={copySource.path}
          sourceTitle={copySource.title}
          kind={copySource.kind}
          organizations={organizationWorkspaces}
          onClose={() => setCopySource(null)}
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
                  : 'Заметка скопирована в организацию',
              );
            }
          }}
        />
      )}
      {instructionBuilderOpen && (
        <InstructionBuilderDialog
          pages={pages}
          folders={collections.map((collection) => collection.path)}
          editing={Boolean(instructionEditor)}
          initialTitle={instructionEditor?.summary.title}
          initialDescription={instructionEditor?.summary.description ?? ''}
          initialSteps={instructionInitialSteps}
          onClose={() => {
            setInstructionBuilderOpen(false);
            setInstructionEditor(null);
          }}
          onCreate={createInstruction}
        />
      )}
      {createDialog && (
        <CreateNoteDialog
          kind={createDialog.kind}
          dir={createDialog.dir}
          initialTitle={createDialog.initialTitle}
          onClose={() => setCreateDialog(null)}
          onCreate={createEntry}
        />
      )}
      {renameTarget && (
        <RenameDialog
          initial={baseOf(renameTarget).replace(/\.md$/i, '')}
          dir={dirOf(renameTarget)}
          isMarkdown={/\.md$/i.test(renameTarget)}
          onClose={() => setRenameTarget(null)}
          onRename={renameEntry}
          onPreview={previewRename}
        />
      )}
      {moveRequest && currentId && (
        <PathPreviewDialog
          vaultId={currentId}
          from={moveRequest.from}
          to={moveRequest.to}
          onClose={() => setMoveRequest(null)}
          onConfirm={performMove}
          onDontAsk={disableMoveConfirm}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          title={findTreeNode(tree, deleteTarget)?.type === 'dir' ? 'Удалить папку?' : 'Удалить заметку?'}
          message={
            findTreeNode(tree, deleteTarget)?.type === 'dir'
              ? `Папка «${deleteTarget}» и всё её содержимое будут удалены. Файлы останутся в истории git.`
              : `Файл «${deleteTarget}» будет удалён. Вернуть его можно через историю git.`
          }
          confirmLabel="Удалить"
          danger
          onClose={() => setDeleteTarget(null)}
          onConfirm={removeEntry}
        />
      )}
      {tabMenu && (
        <div
          className="context-menu"
          style={{ left: tabMenu.x, top: tabMenu.y }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <button
            disabled={tabMenu.path === activePath}
            onClick={() => {
              const path = tabMenu.path;
              setTabMenu(null);
              openInSplit(path);
            }}
          >
            В соседней панели
          </button>
          <button
            onClick={() => {
              const path = tabMenu.path;
              setTabMenu(null);
              closeTab(path);
            }}
          >
            Закрыть
          </button>
          <button
            disabled={tabs.length < 2}
            onClick={() => closeOtherTabs(tabMenu.path)}
          >
            Закрыть другие
          </button>
          <button
            disabled={tabs.findIndex((tab) => tab.path === tabMenu.path) === tabs.length - 1}
            onClick={() => closeTabsToRight(tabMenu.path)}
          >
            Закрыть справа
          </button>
          <button onClick={closeAllTabs}>Закрыть все</button>
        </div>
      )}
      {closeRequest && (
        <UnsavedCloseDialog
          path={closeRequest}
          busy={busy === 'save'}
          onCancel={() => setCloseRequest(null)}
          onSave={() => {
            void (async () => {
              const ok = await save();
              if (!ok) return;
              const path = closeRequest;
              setCloseRequest(null);
              closeTab(path, true);
            })();
          }}
          onDiscard={() => {
            flushDraft();
            const path = closeRequest;
            setCloseRequest(null);
            closeTab(path, true);
          }}
        />
      )}
      {splitCloseOpen && (
        <ConfirmDialog
          title="Закрыть вторую панель?"
          message="Есть несохранённые изменения. Они сохранятся в черновик и останутся доступны при следующем открытии."
          confirmLabel="Закрыть панель"
          onClose={() => setSplitCloseOpen(false)}
          onConfirm={async () => {
            closeSplit(true);
          }}
        />
      )}
      {revertOpen && (
        <ConfirmDialog
          title="Отменить изменения?"
          message="Заметка вернётся к версии с сервера, черновик будет удалён."
          confirmLabel="Отменить изменения"
          danger
          onClose={() => setRevertOpen(false)}
          onConfirm={async () => {
            revertDraft();
            setRevertOpen(false);
          }}
        />
      )}
      {settingsOpen && (
        <SettingsDialog
          userName={displayName}
          userEmail={session.user.email}
          onClose={() => setSettingsOpen(false)}
          onPreview={setUserSettings}
          onSaved={(saved, name) => {
            setUserSettings(saved);
            setDisplayName(name);
            setToast('Настройки сохранены');
          }}
        />
      )}
      {vaultSettingsOpen && activeVault && (
        <VaultSettingsDialog
          vault={activeVault}
          onClose={() => setVaultSettingsOpen(false)}
          onVaultRenamed={(name) => {
            setVaults((previous) =>
              previous.map((vault) => (vault.id === activeVault.id ? { ...vault, name } : vault)),
            );
          }}
          onVaultSettingsSaved={(value) => {
            setNotesOnly(value.notesOnlyDefault);
            localStorage.setItem('vault.notesOnly', value.notesOnlyDefault ? '1' : '0');
            setToast('Настройки репозитория сохранены');
          }}
          onVaultDeleted={() => {
            const remaining = vaults.filter((vault) => vault.id !== activeVault.id);
            setVaults(remaining);
            setVaultSettingsOpen(false);
            setCurrentId(remaining[0]?.id ?? null);
            setToast('Vault удалён');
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
        />
      )}
      {focusMode && (
        <button className="focus-exit" onClick={() => setFocusMode(false)}>
          Выйти из фокуса <kbd>Esc</kbd>
        </button>
      )}
      {toast && (userSettings?.notifications.toasts ?? true) && (
        <div className="toast">{toast}</div>
      )}
    </div>
  );
}
