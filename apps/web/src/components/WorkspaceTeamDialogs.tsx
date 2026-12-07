import type { Vault, Workspace } from '../types';
import { ConnectDialog } from './ConnectDialog';
import { CreateWorkspaceDialog } from './CreateWorkspaceDialog';
import { OrganizationsDialog } from './OrganizationsDialog';
import { WorkspaceMembersDialog } from './WorkspaceMembersDialog';
import { SystemAdminDialog } from './SystemAdminDialog';

type Props = {
  connectOpen: boolean;
  workspaceId: string;
  onCloseConnect: () => void;
  onConnected: (vault: Vault) => void;

  createWorkspaceOpen: boolean;
  onCloseCreateWorkspace: () => void;
  onWorkspaceCreated: (workspace: Workspace, workspaces: Workspace[], vault?: Vault) => void;

  organizationsOpen: boolean;
  workspaces: Workspace[];
  onCloseOrganizations: () => void;
  onSwitchWorkspace: (id: string) => void;
  onAdminWorkspace: (workspace: Workspace) => void;
  onCreateOrganization: () => void;

  membersWorkspace: Workspace | null;
  currentUserId: string;
  onCloseMembers: () => void;
  onWorkspaceDeleted: (workspaces: Workspace[]) => void;
  onConnectVault: () => void;

  systemAdminOpen: boolean;
  onCloseSystemAdmin: () => void;
  onCreateOrganizationFromAdmin: () => void;
};

export function WorkspaceTeamDialogs({
  connectOpen,
  workspaceId,
  onCloseConnect,
  onConnected,
  createWorkspaceOpen,
  onCloseCreateWorkspace,
  onWorkspaceCreated,
  organizationsOpen,
  workspaces,
  onCloseOrganizations,
  onSwitchWorkspace,
  onAdminWorkspace,
  onCreateOrganization,
  membersWorkspace,
  currentUserId,
  onCloseMembers,
  onWorkspaceDeleted,
  onConnectVault,
  systemAdminOpen,
  onCloseSystemAdmin,
  onCreateOrganizationFromAdmin,
}: Props) {
  return (
    <>
      {connectOpen && (
        <ConnectDialog
          onClose={onCloseConnect}
          onConnected={onConnected}
          workspaceId={workspaceId}
        />
      )}
      {createWorkspaceOpen && (
        <CreateWorkspaceDialog
          onClose={onCloseCreateWorkspace}
          onCreated={onWorkspaceCreated}
        />
      )}
      {organizationsOpen && (
        <OrganizationsDialog
          workspaces={workspaces}
          currentWorkspaceId={workspaceId}
          onClose={onCloseOrganizations}
          onOpen={onSwitchWorkspace}
          onAdmin={onAdminWorkspace}
          onCreate={onCreateOrganization}
        />
      )}
      {membersWorkspace && (
        <WorkspaceMembersDialog
          workspace={membersWorkspace}
          currentUserId={currentUserId}
          onClose={onCloseMembers}
          onDeleted={onWorkspaceDeleted}
          variant="page"
          onConnectVault={onConnectVault}
        />
      )}
      {systemAdminOpen && (
        <SystemAdminDialog
          currentUserId={currentUserId}
          onClose={onCloseSystemAdmin}
          onCreateOrganization={onCreateOrganizationFromAdmin}
        />
      )}
    </>
  );
}
