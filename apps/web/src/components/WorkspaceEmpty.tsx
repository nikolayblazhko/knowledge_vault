import type { User, Workspace } from '../types';
import { GearIcon, MenuIcon, PlusIcon } from '../icons';

type Props = {
  user: User;
  workspaces: Workspace[];
  workspaceId: string;
  onSwitchWorkspace: (workspaceId: string) => void;
  onCreateWorkspace: () => void;
  onOrganizations: () => void;
  onAdmin: (workspace: Workspace) => void;
  onConnect: () => void;
  onSystemAdmin?: () => void;
  onLogout: () => void;
};

export function WorkspaceEmpty({
  user,
  workspaces,
  workspaceId,
  onSwitchWorkspace,
  onCreateWorkspace,
  onOrganizations,
  onAdmin,
  onConnect,
  onSystemAdmin,
  onLogout,
}: Props) {
  const workspace =
    workspaces.find((item) => item.id === workspaceId) ?? workspaces[0] ?? null;
  const isOrganization = workspace?.kind === 'organization';
  const canAdmin = isOrganization && (workspace.role === 'owner' || workspace.role === 'admin');

  return (
    <div className="empty-workspace">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">V</span>
          <span className="brand-name">Vault</span>
        </div>
        <div className="workspace-switcher">
          <select
            className="workspace-select"
            value={workspaceId}
            onChange={(event) => onSwitchWorkspace(event.target.value)}
            aria-label="Организация или личное пространство"
          >
            {workspaces.map((item) => (
              <option key={item.id} value={item.id}>
                {item.kind === 'organization' ? item.name : 'Личное пространство'}
              </option>
            ))}
          </select>
          <button
            className="icon-btn"
            onClick={onCreateWorkspace}
            title="Создать организацию"
            aria-label="Создать организацию"
          >
            <PlusIcon />
          </button>
          <button
            className="icon-btn"
            onClick={onOrganizations}
            title="Все пространства"
            aria-label="Все пространства"
          >
            <MenuIcon />
          </button>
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
        <span className="grow" />
        <span className="onboard-user">{user.name}</span>
        {onSystemAdmin && (
          <button className="btn ghost" onClick={onSystemAdmin}>Система</button>
        )}
        <button className="btn ghost" onClick={onLogout}>Выйти</button>
      </header>

      <main className="empty-workspace-main">
        <div className="empty-workspace-card">
          <span className="eyebrow">
            {isOrganization ? 'организация' : 'личное пространство'}
          </span>
          <h1>
            {isOrganization
              ? `В организации «${workspace.name}» пока нет репозиториев`
              : 'В личном пространстве пока нет репозитория'}
          </h1>
          <p>
            Создайте локальную базу знаний на сервере или подключите существующий
            git-репозиторий. Это можно сделать сейчас или позже.
          </p>
          <div className="empty-workspace-actions">
            <button className="btn primary" onClick={onConnect}>
              <PlusIcon /> Создать или подключить репозиторий
            </button>
            {canAdmin && (
              <button className="btn" onClick={() => onAdmin(workspace)}>
                <GearIcon /> Администрирование
              </button>
            )}
            <button className="btn" onClick={onOrganizations}>Все пространства</button>
          </div>
          {isOrganization && (
            <p className="empty-workspace-hint">
              Участников и удаление организации можно настроить до создания первого репозитория.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
