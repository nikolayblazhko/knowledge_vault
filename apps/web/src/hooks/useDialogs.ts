import { useCallback, useState } from 'react';
import type { AdminTab } from '../components/AdminTabsBar';
import { HOME, type Route } from '../router';
import type { Workspace } from '../types';

export type CreateDialog = {
  kind: 'note' | 'folder';
  dir: string;
  initialTitle?: string;
};

type Navigate = (route: Route, options?: { replace?: boolean }) => void;

type Options = {
  navigate: Navigate;
  workspaces: Workspace[];
  workspaceId: string;
  currentId: string | null;
  setMainView: (view: 'home') => void;
  setMobileNavOpen: (open: boolean) => void;
};

/**
 * Owns every overlay/dialog flag plus the admin tab strip, so the workspace
 * component only wires rendering. All navigation side effects stay here to
 * keep "open a dialog" and "change the URL" atomic.
 */
export function useDialogs({
  navigate,
  workspaces,
  workspaceId,
  currentId,
  setMainView,
  setMobileNavOpen,
}: Options) {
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
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyPath, setHistoryPath] = useState<string | null>(null);
  const [revertOpen, setRevertOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [createDialog, setCreateDialog] = useState<CreateDialog | null>(null);
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [moveRequest, setMoveRequest] = useState<{ from: string; to: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [vaultSettingsOpen, setVaultSettingsOpen] = useState(false);

  const openFolderToc = useCallback(
    (path: string) => {
      setFolderTocPath(path);
      setSystemAdminOpen(false);
      setMembersWorkspace(null);
      setActiveAdminId(null);
      setMobileNavOpen(false);
    },
    // setMobileNavOpen is a hook setter; the local one shadows it on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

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
    [openFolderToc, setMainView, navigate, workspaces, workspaceId, currentId],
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

  /** Escape closes every transient surface, most specific first. */
  const closeAllDialogs = useCallback(() => {
    setMenuOpen(false);
    setCreateDialog(null);
    setRenameTarget(null);
    setMoveRequest(null);
    setDeleteTarget(null);
    setHistoryOpen(false);
    setRevertOpen(false);
    setConnectOpen(false);
    setCopySource(null);
    setVaultSettingsOpen(false);
    setSettingsOpen(false);
    setOrganizationsOpen(false);
    setCreateWorkspaceOpen(false);
    setMobileNavOpen(false);
  }, []);

  return {
    createWorkspaceOpen,
    setCreateWorkspaceOpen,
    membersWorkspace,
    setMembersWorkspace,
    organizationsOpen,
    setOrganizationsOpen,
    systemAdminOpen,
    setSystemAdminOpen,
    adminTabs,
    setAdminTabs,
    folderTocPath,
    setFolderTocPath,
    activeAdminId,
    setActiveAdminId,
    copySource,
    setCopySource,
    historyOpen,
    setHistoryOpen,
    historyPath,
    setHistoryPath,
    revertOpen,
    setRevertOpen,
    connectOpen,
    setConnectOpen,
    createDialog,
    setCreateDialog,
    renameTarget,
    setRenameTarget,
    moveRequest,
    setMoveRequest,
    deleteTarget,
    setDeleteTarget,
    menuOpen,
    setMenuOpen,
    settingsOpen,
    setSettingsOpen,
    vaultSettingsOpen,
    setVaultSettingsOpen,
    openFolderToc,
    openSystemAdmin,
    openOrganizationAdmin,
    showOrganizationAdmin,
    showSystemAdmin,
    showFolderToc,
    activateAdminTab,
    closeAdminTab,
    closeAllDialogs,
  };
}
