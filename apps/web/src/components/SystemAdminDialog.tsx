import { useCallback, useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { AdminOverview, AdminUser, AdminWorkspace } from '../types';
import { IconSpinner, PlusIcon, XIcon } from '../icons';
import { ConfirmDialog } from './ConfirmDialog';
import { Modal } from './Modal';
import { SystemMailSettings } from './SystemMailSettings';
import { SystemBackupSettings } from './SystemBackupSettings';
import { formatDateTime, pluralRu } from '../utils';
import { TERMS } from '../i18n';

type Props = {
  currentUserId: string;
  onClose: () => void;
  onCreateOrganization: () => void;
  variant?: 'modal' | 'page';
};

type Tab = 'overview' | 'organizations' | 'users' | 'mail' | 'backup';

export function SystemAdminDialog({ currentUserId, onClose, onCreateOrganization, variant = 'modal' }: Props) {
  const isPage = variant === 'page';
  const [tab, setTab] = useState<Tab>('overview');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [organizations, setOrganizations] = useState<AdminWorkspace[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminWorkspace | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextOverview, nextOrganizations, nextUsers] = await Promise.all([
        api.adminOverview(),
        api.adminWorkspaces(),
        api.adminUsers(),
      ]);
      setOverview(nextOverview);
      setOrganizations(nextOrganizations.workspaces);
      setUsers(nextUsers.users);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleAdmin(user: AdminUser) {
    setError(null);
    try {
      await api.setSystemAdmin(user.id, !user.isSystemAdmin);
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function deleteOrganization(workspace: AdminWorkspace) {
    setError(null);
    await api.adminDeleteWorkspace(workspace.id);
    await load();
  }

  const body = (
    <>
        <div className={isPage ? 'admin-page-head' : 'modal-head'}>
          <div>
            <h2>Администрирование системы</h2>
            <p>Все {TERMS.organizationGenitive} и пользователи инсталляции</p>
          </div>
          {isPage ? (
            <button className="btn" onClick={onClose}>← Назад</button>
          ) : (
            <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><XIcon /></button>
          )}
        </div>

        <div className="system-admin-actions">
          <button className="btn" onClick={() => void load()} disabled={loading}>Обновить</button>
        </div>

        <div className="system-tabs">
          <button className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>Обзор</button>
          <button className={tab === 'organizations' ? 'active' : ''} onClick={() => setTab('organizations')}>
            {TERMS.organizationPlural} <span>{organizations.length}</span>
          </button>
          <button className={tab === 'users' ? 'active' : ''} onClick={() => setTab('users')}>
            Пользователи <span>{users.length}</span>
          </button>
          <button className={tab === 'mail' ? 'active' : ''} onClick={() => setTab('mail')}>
            Почта
          </button>
          <button className={tab === 'backup' ? 'active' : ''} onClick={() => setTab('backup')}>
            Резервные копии
          </button>
        </div>

        {error && <div className="form-error settings-error">{error}</div>}
        {loading ? (
          <div className="settings-loading"><IconSpinner className="spin" /> Загружаю…</div>
        ) : tab === 'overview' && overview ? (
          <div className="system-overview">
            <button className="system-stat system-stat-link" onClick={() => setTab('organizations')}>
              <strong>{overview.organizations}</strong>
              <span>{pluralRu(overview.organizations, TERMS.organizationLower, TERMS.organizationGenitive, TERMS.organizationPluralGenitive)}</span>
            </button>
            <button className="system-stat system-stat-link" onClick={() => setTab('users')}>
              <strong>{overview.users}</strong>
              <span>{pluralRu(overview.users, 'пользователь', 'пользователя', 'пользователей')}</span>
            </button>
            <div className="system-stat">
              <strong>{overview.vaults}</strong>
              <span>{pluralRu(overview.vaults, TERMS.repositoryLower, TERMS.repositoryGenitive, TERMS.repositoryPluralGenitive)}</span>
            </div>
            <div className="system-stat">
              <strong>{overview.notes}</strong>
              <span>{pluralRu(overview.notes, 'страница', 'страницы', 'страниц')}</span>
            </div>
            <div className="system-stat">
              <strong>{overview.personal}</strong>
              <span>{pluralRu(overview.personal, `личное ${TERMS.spaceLower}`, `личных ${TERMS.spaceGenitive}`, `личных ${TERMS.spacePluralGenitive}`)}</span>
            </div>
          </div>
        ) : tab === 'organizations' ? (
          <div className="system-list">
            {organizations.length === 0 ? (
              <div className="system-empty">
                <strong>{TERMS.organizationPluralGenitive} пока нет</strong>
                <p>Создайте первую {TERMS.organizationAccusative} и настройте её {TERMS.spaceLower}.</p>
                <button className="btn primary" onClick={onCreateOrganization}>
                  <PlusIcon /> Создать {TERMS.organizationAccusative}
                </button>
              </div>
            ) : (
              organizations.map((workspace) => (
                <div className="system-row" key={workspace.id}>
                  <span className="org-list-icon">▦</span>
                  <span className="system-row-main">
                    <strong>{workspace.name}</strong>
                    <small>
                      владелец: {workspace.ownerName ?? '—'} · {workspace.members}{' '}
                      {pluralRu(workspace.members, 'участник', 'участника', 'участников')} ·{' '}
                      {workspace.vaults}{' '}
                      {pluralRu(workspace.vaults, TERMS.repositoryLower, TERMS.repositoryGenitive, TERMS.repositoryPluralGenitive)}
                      {' · '}создана {formatDateTime(workspace.createdAt)}
                    </small>
                  </span>
                  <button
                    className="btn danger"
                    onClick={() => setDeleteTarget(workspace)}
                  >
                    Удалить
                  </button>
                </div>
              ))
            )}
          </div>
        ) : tab === 'mail' ? (
          <SystemMailSettings />
        ) : tab === 'backup' ? (
          <SystemBackupSettings />
        ) : (
          <div className="system-list">
            {users.map((user) => (
              <div className="system-row" key={user.id}>
                <span className="member-avatar">{user.name.slice(0, 2).toUpperCase()}</span>
                <span className="system-row-main">
                  <strong>
                    {user.name}{user.id === currentUserId ? ' · вы' : ''}
                    {user.isSystemAdmin && <em className="system-chip">системный админ</em>}
                  </strong>
                  <small>
                    {user.email} · {user.workspaces}{' '}
                    {pluralRu(user.workspaces, TERMS.spaceLower, TERMS.spaceGenitive, TERMS.spacePluralGenitive)}
                    {' · '}с {formatDateTime(user.createdAt)}
                  </small>
                </span>
                <button className="btn" onClick={() => void toggleAdmin(user)}>
                  {user.isSystemAdmin ? 'Снять админа' : 'Сделать админом'}
                </button>
              </div>
            ))}
          </div>
        )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Удалить ${TERMS.organizationAccusative}?`}
          message={`${TERMS.organization} «${deleteTarget.name}» будет удалена вместе со всеми ${TERMS.repositoryPluralInstrumental} и участниками. Это действие необратимо.`}
          confirmLabel={`Удалить ${TERMS.organizationAccusative}`}
          danger
          confirmationText={deleteTarget.name}
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => deleteOrganization(deleteTarget)}
        />
      )}
    </>
  );

  if (isPage) {
    return <section className="admin-page">{body}</section>;
  }

  return (
    <Modal ariaLabel="Администрирование системы" onClose={onClose} className="system-admin">
      {body}
    </Modal>
  );
}
