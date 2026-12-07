import { useCallback, useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { Workspace, WorkspaceInvitation, WorkspaceMember } from '../types';
import { IconSpinner, XIcon } from '../icons';
import { DepartmentsPanel } from './DepartmentsPanel';
import { AccessPoliciesPanel } from './AccessPoliciesPanel';
import { ConfirmDialog } from './ConfirmDialog';

type Props = {
  workspace: Workspace;
  currentUserId: string;
  onClose: () => void;
  onDeleted: (workspaces: Workspace[]) => void;
  variant?: 'modal' | 'page';
  onConnectVault?: () => void;
};

const ROLE_LABELS: Record<string, string> = {
  owner: 'Владелец',
  admin: 'Администратор',
  editor: 'Редактор',
  viewer: 'Читатель',
};

export function WorkspaceMembersDialog({
  workspace,
  currentUserId,
  onClose,
  onDeleted,
  variant = 'modal',
  onConnectVault,
}: Props) {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inviteRole, setInviteRole] = useState<'admin' | 'editor' | 'viewer'>('editor');
  const [invitation, setInvitation] = useState<WorkspaceInvitation | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [tab, setTab] = useState<'members' | 'departments' | 'access'>('members');
  const [removeTarget, setRemoveTarget] = useState<WorkspaceMember | null>(null);

  const canManage = workspace.role === 'owner' || workspace.role === 'admin';
  const inviteLink = invitation
    ? `${window.location.origin}${invitation.path}`
    : '';

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.workspaceMembers(workspace.id);
      setMembers(response.members);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createInvite() {
    if (!canManage || inviteBusy) return;
    setInviteBusy(true);
    setError(null);
    try {
      setInvitation(await api.inviteToWorkspace(workspace.id, inviteRole));
    } catch (err) {
      setError(describeError(err));
    } finally {
      setInviteBusy(false);
    }
  }

  async function copyLink() {
    if (!invitation) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
    } catch {
      // Clipboard may be unavailable; the link remains selectable.
    }
  }

  async function changeRole(member: WorkspaceMember, role: 'admin' | 'editor' | 'viewer') {
    if (!canManage || member.role === 'owner') return;
    setError(null);
    try {
      await api.updateWorkspaceMember(workspace.id, member.id, role);
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function deleteOrganization() {
    if (!canManage || deleteBusy || deleteConfirm.trim() !== workspace.name) return;
    setDeleteBusy(true);
    setError(null);
    try {
      const result = await api.deleteWorkspace(workspace.id);
      onDeleted(result.workspaces);
      onClose();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setDeleteBusy(false);
    }
  }

  async function removeMember(member: WorkspaceMember) {
    if (!canManage || member.role === 'owner') return;
    setError(null);
    await api.removeWorkspaceMember(workspace.id, member.id);
    await load();
  }

  return (
    <div
      className="modal-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal workspace-members" role="dialog" aria-modal="true" aria-label="Участники организации">
        <div className="modal-head">
          <div>
            <h2>Администрирование организации</h2>
            <p>{workspace.name} · {members.length} участников</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><XIcon /></button>
        </div>

        {error && <div className="form-error settings-error">{error}</div>}

        <div className="org-tabs" role="tablist" aria-label="Разделы организации">
          <button
            role="tab"
            aria-selected={tab === 'members'}
            className={tab === 'members' ? 'active' : ''}
            onClick={() => setTab('members')}
          >
            Участники
          </button>
          <button
            role="tab"
            aria-selected={tab === 'departments'}
            className={tab === 'departments' ? 'active' : ''}
            onClick={() => setTab('departments')}
          >
            Отделы
          </button>
          <button
            role="tab"
            aria-selected={tab === 'access'}
            className={tab === 'access' ? 'active' : ''}
            onClick={() => setTab('access')}
          >
            Доступ
          </button>
        </div>

        {tab === 'members' && (
          <>
        {canManage && (
          <section className="members-invite">
            <div className="members-section-title">Пригласить по ссылке</div>
            <div className="members-invite-row">
              <select
                value={inviteRole}
                onChange={(event) => setInviteRole(event.target.value as typeof inviteRole)}
              >
                <option value="editor">Редактор</option>
                <option value="viewer">Читатель</option>
                <option value="admin">Администратор</option>
              </select>
              <button className="btn primary" onClick={() => void createInvite()} disabled={inviteBusy}>
                {inviteBusy && <IconSpinner className="spin" />}
                Создать ссылку
              </button>
            </div>
            {invitation && (
              <div className="members-link">
                <input readOnly value={inviteLink} onFocus={(event) => event.target.select()} />
                <button className="btn" onClick={() => void copyLink()}>Копировать</button>
                <small>Одноразовая ссылка, действует 7 дней.</small>
              </div>
            )}
          </section>
        )}

        <section className="members-list">
          <div className="members-section-title">Состав</div>
          {loading ? (
            <div className="settings-loading"><IconSpinner className="spin" /> Загружаю…</div>
          ) : (
            members.map((member) => (
              <div className="member-row" key={member.id}>
                <span className="member-avatar">{member.name.slice(0, 2).toUpperCase()}</span>
                <span className="member-main">
                  <strong>{member.name}{member.id === currentUserId ? ' · вы' : ''}</strong>
                  <small>{member.email}</small>
                </span>
                {canManage && member.role !== 'owner' ? (
                  <select
                    className="member-role"
                    value={member.role}
                    onChange={(event) =>
                      void changeRole(member, event.target.value as 'admin' | 'editor' | 'viewer')
                    }
                    aria-label={`Роль ${member.name}`}
                  >
                    <option value="admin">Администратор</option>
                    <option value="editor">Редактор</option>
                    <option value="viewer">Читатель</option>
                  </select>
                ) : (
                  <span className="member-role-label">{ROLE_LABELS[member.role] ?? member.role}</span>
                )}
                {canManage && member.role !== 'owner' && (
                  <button
                    className="icon-btn member-remove"
                    onClick={() => setRemoveTarget(member)}
                    title="Удалить из организации"
                    aria-label={`Удалить ${member.name}`}
                  >
                    ×
                  </button>
                )}
              </div>
            ))
          )}
        </section>
          </>
        )}

        {tab === 'departments' && (
          <DepartmentsPanel workspaceId={workspace.id} members={members} canManage={canManage} />
        )}

        {tab === 'access' && (
          <AccessPoliciesPanel
            workspaceId={workspace.id}
            onConnectVault={() => {
              onClose();
              onConnectVault?.();
            }}
          />
        )}

        {tab === 'members' && canManage && (
          <section className="org-danger">
            <div className="members-section-title">Удаление организации</div>
            <p>
              Будут удалены участники, приглашения, настройки и все репозитории организации.
              Действие необратимо; git-история удалённых репозиториев также будет удалена.
            </p>
            <div className="members-invite-row">
              <input
                value={deleteConfirm}
                onChange={(event) => setDeleteConfirm(event.target.value)}
                placeholder={workspace.name}
                aria-label="Название организации для подтверждения"
              />
              <button
                className="btn danger"
                disabled={deleteBusy || deleteConfirm.trim() !== workspace.name}
                onClick={() => void deleteOrganization()}
              >
                {deleteBusy ? <IconSpinner className="spin" /> : null}
                Удалить организацию
              </button>
            </div>
          </section>
        )}
      </div>

      {removeTarget && (
        <ConfirmDialog
          title="Удалить участника?"
          message={`${removeTarget.name} потеряет доступ к организации «${workspace.name}».`}
          confirmLabel="Удалить участника"
          danger
          onClose={() => setRemoveTarget(null)}
          onConfirm={() => removeMember(removeTarget)}
        />
      )}
    </div>
  );
}
