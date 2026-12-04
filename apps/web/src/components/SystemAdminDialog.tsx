import { useCallback, useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { AdminOverview, AdminUser, AdminWorkspace } from '../types';
import { IconSpinner, XIcon } from '../icons';

type Props = {
  currentUserId: string;
  onClose: () => void;
};

type Tab = 'overview' | 'organizations' | 'users';

export function SystemAdminDialog({ currentUserId, onClose }: Props) {
  const [tab, setTab] = useState<Tab>('overview');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [organizations, setOrganizations] = useState<AdminWorkspace[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
    if (!window.confirm(`Удалить организацию «${workspace.name}» со всеми репозиториями?`)) return;
    setError(null);
    try {
      await api.adminDeleteWorkspace(workspace.id);
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <div
      className="modal-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal system-admin" role="dialog" aria-modal="true" aria-label="Администрирование системы">
        <div className="modal-head">
          <div>
            <h2>Администрирование системы</h2>
            <p>Все организации и пользователи инсталляции</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><XIcon /></button>
        </div>

        <div className="system-tabs">
          <button className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>Обзор</button>
          <button className={tab === 'organizations' ? 'active' : ''} onClick={() => setTab('organizations')}>
            Организации <span>{organizations.length}</span>
          </button>
          <button className={tab === 'users' ? 'active' : ''} onClick={() => setTab('users')}>
            Пользователи <span>{users.length}</span>
          </button>
        </div>

        {error && <div className="form-error settings-error">{error}</div>}
        {loading ? (
          <div className="settings-loading"><IconSpinner className="spin" /> Загружаю…</div>
        ) : tab === 'overview' && overview ? (
          <div className="system-overview">
            <div className="system-stat"><strong>{overview.organizations}</strong><span>организаций</span></div>
            <div className="system-stat"><strong>{overview.users}</strong><span>пользователей</span></div>
            <div className="system-stat"><strong>{overview.vaults}</strong><span>репозиториев</span></div>
            <div className="system-stat"><strong>{overview.notes}</strong><span>страниц</span></div>
            <div className="system-stat"><strong>{overview.personal}</strong><span>личных пространств</span></div>
          </div>
        ) : tab === 'organizations' ? (
          <div className="system-list">
            {organizations.length === 0 ? (
              <div className="knowledge-empty">Организаций пока нет.</div>
            ) : (
              organizations.map((workspace) => (
                <div className="system-row" key={workspace.id}>
                  <span className="org-list-icon">▦</span>
                  <span className="system-row-main">
                    <strong>{workspace.name}</strong>
                    <small>
                      владелец: {workspace.ownerName ?? '—'} · {workspace.members} участников ·{' '}
                      {workspace.vaults} репозиториев
                    </small>
                  </span>
                  <button
                    className="btn danger"
                    onClick={() => void deleteOrganization(workspace)}
                  >
                    Удалить
                  </button>
                </div>
              ))
            )}
          </div>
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
                  <small>{user.email} · пространств: {user.workspaces}</small>
                </span>
                <button className="btn" onClick={() => void toggleAdmin(user)}>
                  {user.isSystemAdmin ? 'Снять админа' : 'Сделать админом'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
