import type { Workspace } from '../types';
import { GearIcon, PlusIcon, XIcon } from '../icons';

type Props = {
  workspaces: Workspace[];
  currentWorkspaceId: string;
  onClose: () => void;
  onOpen: (workspaceId: string) => void;
  onAdmin: (workspace: Workspace) => void;
  onCreate: () => void;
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
    <div
      className="modal-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal organizations-dialog" role="dialog" aria-modal="true" aria-label="Организации">
        <div className="modal-head">
          <div>
            <h2>Пространства</h2>
            <p>Личные и командные базы знаний</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><XIcon /></button>
        </div>

        <div className="org-list">
          {workspaces.map((workspace) => {
            const isOrganization = workspace.kind === 'organization';
            const canAdmin =
              isOrganization && (workspace.role === 'owner' || workspace.role === 'admin');
            return (
              <div
                className={`org-list-row${workspace.id === currentWorkspaceId ? ' current' : ''}`}
                key={workspace.id}
              >
                <span className={isOrganization ? 'org-list-icon' : 'org-list-icon personal'}>
                  {isOrganization ? '▦' : '◇'}
                </span>
                <span className="org-list-main">
                  <strong>{isOrganization ? workspace.name : 'Личное пространство'}</strong>
                  <small>
                    {isOrganization ? 'организация' : 'только вы'} ·{' '}
                    {ROLE_LABELS[workspace.role] ?? workspace.role}
                    {typeof workspace.vaultsCount === 'number'
                      ? ` · ${workspace.vaultsCount} репозиториев`
                      : ''}
                  </small>
                </span>
                {workspace.id !== currentWorkspaceId && (
                  <button className="btn" onClick={() => onOpen(workspace.id)}>Открыть</button>
                )}
                {canAdmin && (
                  <button
                    className="icon-btn"
                    onClick={() => onAdmin(workspace)}
                    title="Администрирование организации"
                    aria-label="Администрирование организации"
                  >
                    <GearIcon />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="org-list-actions">
          <button className="btn primary" onClick={onCreate}>
            <PlusIcon /> Создать организацию
          </button>
          <button className="btn" onClick={onClose}>Закрыть</button>
        </div>
      </div>
    </div>
  );
}
