import type { User, Workspace } from '../types';
import { GearIcon, MenuIcon, PlusIcon } from '../icons';
import { TERMS } from '../i18n';

type Props = {
  user: User;
  workspaces: Workspace[];
  workspaceId: string;
  onSwitchWorkspace: (workspaceId: string) => void;
  onCreateWorkspace?: () => void;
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
            aria-label={`${TERMS.organization} или личное ${TERMS.spaceLower}`}
          >
            {workspaces.map((item) => (
              <option key={item.id} value={item.id}>
                {item.kind === 'organization' ? item.name : `Личное ${TERMS.spaceLower}`}
              </option>
            ))}
          </select>
          {onCreateWorkspace && (
            <button
              className="icon-btn"
              onClick={onCreateWorkspace}
              title={`Создать ${TERMS.organizationAccusative}`}
              aria-label={`Создать ${TERMS.organizationAccusative}`}
            >
              <PlusIcon />
            </button>
          )}
          <button
            className="icon-btn"
            onClick={onOrganizations}
            title={`Все ${TERMS.spaceGenitive}`}
            aria-label={`Все ${TERMS.spaceGenitive}`}
          >
            <MenuIcon />
          </button>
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
        <span className="grow" />
        <span className="empty-workspace-user">{user.name}</span>
        {onSystemAdmin && (
          <button className="btn ghost" onClick={onSystemAdmin}>Система</button>
        )}
        <button className="btn ghost" onClick={onLogout}>Выйти</button>
      </header>

      <main className="empty-workspace-main">
        <div className="empty-workspace-card">
          <span className="eyebrow">
            {isOrganization ? TERMS.organizationLower : `личное ${TERMS.spaceLower}`}
          </span>
          <h1>
            {isOrganization
              ? `В ${TERMS.organizationGenitive} «${workspace.name}» пока нет ${TERMS.repositoryPluralGenitive}`
              : `В личном ${TERMS.spacePrepositional} пока нет ${TERMS.repositoryGenitive}`}
          </h1>
          <p>
            Создайте локальную базу знаний на сервере или подключите существующий
            git-{TERMS.repositoryLower}. Это можно сделать сейчас или позже.
          </p>
          <div className="empty-workspace-actions">
            <button className="btn primary" onClick={onConnect}>
              <PlusIcon /> Создать или подключить {TERMS.repositoryLower}
            </button>
            {canAdmin && (
              <button className="btn" onClick={() => onAdmin(workspace)}>
                <GearIcon /> Администрирование
              </button>
            )}
            <button className="btn" onClick={onOrganizations}>Все {TERMS.spaceGenitive}</button>
          </div>
          <div className="empty-steps">
            <button className="empty-step" onClick={onConnect}>
              <span className="empty-step-num">1</span>
              <strong>Создать {TERMS.repositoryLower}</strong>
              <small>Локальная база знаний на сервере.</small>
            </button>
            <button className="empty-step" onClick={onConnect}>
              <span className="empty-step-num">2</span>
              <strong>Подключить git</strong>
              <small>Существующий git-{TERMS.repositoryLower} по адресу remote.</small>
            </button>
            <div className="empty-step" aria-disabled="true">
              <span className="empty-step-num">3</span>
              <strong>Написать первую заметку</strong>
              <small>Появится после шага 1.</small>
            </div>
          </div>
          {isOrganization && (
            <p className="empty-workspace-hint">
              Участников и удаление {TERMS.organizationGenitive} можно настроить до создания первого {TERMS.repositoryGenitive}.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
