import type { Workspace } from '../types';
import { Modal } from './Modal';
import { GearIcon, PlusIcon, XIcon } from '../icons';
import { TERMS } from '../i18n';
import { pluralRu } from '../utils';

type Props = {
  workspaces: Workspace[];
  currentWorkspaceId: string;
  onClose: () => void;
  onOpen: (workspaceId: string) => void;
  onAdmin: (workspace: Workspace) => void;
  onCreate?: () => void;
};

const ROLE_LABELS: Record<string, string> = {
  owner: 'владелец',
  admin: 'администратор',
  editor: 'редактор',
  viewer: 'читатель',
};

export function OrganizationsDialog({
  workspaces,
  currentWorkspaceId,
  onClose,
  onOpen,
  onAdmin,
  onCreate,
}: Props) {
  return (
    <Modal ariaLabel={TERMS.spacePlural} onClose={onClose} className="organizations-dialog">
        <div className="modal-head">
          <div>
            <h2>{TERMS.spacePlural}</h2>
            <p>Личные и командные базы знаний</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><XIcon /></button>
        </div>

        <div className="org-list">
          {workspaces.map((workspace) => {
            const isOrganization = workspace.kind === 'organization';
            const canAdmin =
              isOrganization && (workspace.role === 'owner' || workspace.role === 'admin');
            const pendingCount =
              canAdmin && typeof workspace.pendingInvitations === 'number'
                ? workspace.pendingInvitations
                : 0;
            return (
              <div
                className={`org-list-row${workspace.id === currentWorkspaceId ? ' current' : ''}`}
                key={workspace.id}
              >
                <span className={isOrganization ? 'org-list-icon' : 'org-list-icon personal'}>
                  {isOrganization ? '▦' : '◇'}
                </span>
                <span className="org-list-main">
                  <strong>{isOrganization ? workspace.name : `Личное ${TERMS.spaceLower}`}</strong>
                  <small>
                    {isOrganization ? TERMS.organizationLower : 'только вы'} ·{' '}
                    {ROLE_LABELS[workspace.role] ?? workspace.role}
                    {typeof workspace.vaultsCount === 'number'
                      ? ` · ${workspace.vaultsCount} ${TERMS.repositoryPluralGenitive}`
                      : ''}
                  </small>
                </span>
                {pendingCount > 0 && (
                  <span
                    className="org-pending-badge"
                    title={`${pendingCount} ${pluralRu(pendingCount, 'приглашение', 'приглашения', 'приглашений')} ожидают ответа`}
                    aria-label={`${pendingCount} ${pluralRu(pendingCount, 'приглашение', 'приглашения', 'приглашений')} ожидают ответа`}
                  >
                    {pendingCount}
                  </span>
                )}
                {workspace.id !== currentWorkspaceId && (
                  <button className="btn" onClick={() => onOpen(workspace.id)}>Открыть</button>
                )}
                {canAdmin && (
                  <button
                    className="icon-btn"
                    onClick={() => onAdmin(workspace)}
                    title={`Администрирование ${TERMS.organizationGenitive}`}
                    aria-label={`Администрирование ${TERMS.organizationGenitive}`}
                  >
                    <GearIcon />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="org-list-actions">
          {onCreate && (
            <button className="btn primary" onClick={onCreate}>
              <PlusIcon /> Создать {TERMS.organizationAccusative}
            </button>
          )}
          <button className="btn" onClick={onClose}>Закрыть</button>
        </div>
    </Modal>
  );
}
