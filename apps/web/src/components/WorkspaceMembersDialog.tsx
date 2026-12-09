import { useCallback, useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { PendingInvitation, Workspace, WorkspaceInvitation, WorkspaceMember } from '../types';
import { formatDateTime, pluralRu } from '../utils';
import { IconSpinner, PlusIcon, XIcon } from '../icons';
import { DepartmentsPanel } from './DepartmentsPanel';
import { AccessPoliciesPanel } from './AccessPoliciesPanel';
import { ConfirmDialog } from './ConfirmDialog';
import { TERMS } from '../i18n';

type Props = {
  workspace: Workspace;
  currentUserId: string;
  onClose: () => void;
  onDeleted: (workspaces: Workspace[]) => void;
  variant?: 'modal' | 'page';
  onConnectVault?: () => void;
  onPendingCountChange?: (workspaceId: string, count: number) => void;
};

type Tab = 'overview' | 'access' | 'members' | 'departments' | 'settings';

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
  onPendingCountChange,
}: Props) {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inviteRole, setInviteRole] = useState<'admin' | 'editor' | 'viewer'>('editor');
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitation, setInvitation] = useState<WorkspaceInvitation | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [pending, setPending] = useState<PendingInvitation[]>([]);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [resentId, setResentId] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [tab, setTab] = useState<Tab>(variant === 'page' ? 'overview' : 'members');
  const [removeTarget, setRemoveTarget] = useState<WorkspaceMember | null>(null);

  const canManage = workspace.role === 'owner' || workspace.role === 'admin';
  const inviteLink = invitation
    ? `${window.location.origin}${invitation.path}`
    : '';

  const applyPending = useCallback(
    (next: PendingInvitation[]) => {
      setPending(next);
      onPendingCountChange?.(workspace.id, next.length);
    },
    [onPendingCountChange, workspace.id],
  );

  const loadPending = useCallback(async () => {
    if (!canManage) {
      setPending([]);
      return;
    }
    try {
      const response = await api.workspaceInvitations(workspace.id);
      applyPending(Array.isArray(response.invitations) ? response.invitations : []);
    } catch {
      // The list is optional: older APIs do not expose it yet.
      applyPending([]);
    }
  }, [applyPending, canManage, workspace.id]);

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
    await loadPending();
  }, [loadPending, workspace.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createInvite() {
    if (!canManage || inviteBusy) return;
    const email = inviteEmail.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Укажите корректный адрес почты');
      return;
    }
    setInviteBusy(true);
    setError(null);
    try {
      setInvitation(await api.inviteToWorkspace(workspace.id, inviteRole, email || undefined));
      setInviteEmail('');
      setResentId(null);
      await loadPending();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setInviteBusy(false);
    }
  }

  async function revokePendingInvitation(item: PendingInvitation) {
    if (!canManage || revokingId || resendingId) return;
    setRevokingId(item.id);
    setError(null);
    try {
      await api.revokeWorkspaceInvitation(workspace.id, item.id);
      applyPending(pending.filter((entry) => entry.id !== item.id));
      if (resentId === item.id) setResentId(null);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setRevokingId(null);
    }
  }

  async function resendPendingInvitation(item: PendingInvitation) {
    if (!canManage || !item.email || resendingId || revokingId) return;
    setResendingId(item.id);
    setError(null);
    try {
      // The response carries the rotated link, so the copy fallback stays usable
      // even when the mail server is not configured.
      setInvitation(await api.resendWorkspaceInvitation(workspace.id, item.id));
      setResentId(item.id);
      await loadPending();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setResendingId(null);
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

  const isPage = variant === 'page';

  const header = (
    <div className={isPage ? 'org-admin-head' : 'modal-head'}>
      <div>
        <h2>Администрирование {TERMS.organizationGenitive}</h2>
        <p>{workspace.name} · {members.length} участников</p>
      </div>
      {isPage ? (
        <button className="btn" onClick={onClose}>← Назад</button>
      ) : (
        <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><XIcon /></button>
      )}
    </div>
  );

  const body = (
    <>
      {isPage && (
        <div className="org-admin-actions">
          <button className="btn primary" onClick={() => setTab('members')}>
            <PlusIcon /> Пригласить
          </button>
          <button className="btn" onClick={onConnectVault}>
            <PlusIcon /> Новый {TERMS.repositoryLower}
          </button>
        </div>
      )}

      {error && <div className="form-error settings-error">{error}</div>}

      <div className="org-tabs" role="tablist" aria-label={`Разделы ${TERMS.organizationGenitive}`}>
        <button role="tab" aria-selected={tab === 'overview'} className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>Обзор</button>
        <button role="tab" aria-selected={tab === 'access'} className={tab === 'access' ? 'active' : ''} onClick={() => setTab('access')}>Доступ</button>
        <button role="tab" aria-selected={tab === 'members'} className={tab === 'members' ? 'active' : ''} onClick={() => setTab('members')}>
          Участники
          {canManage && pending.length > 0 && (
            <span
              className="tab-count"
              title={`${pending.length} ${pluralRu(pending.length, 'приглашение', 'приглашения', 'приглашений')} ожидают ответа`}
            >
              {pending.length}
            </span>
          )}
        </button>
        <button role="tab" aria-selected={tab === 'departments'} className={tab === 'departments' ? 'active' : ''} onClick={() => setTab('departments')}>Отделы</button>
        <button role="tab" aria-selected={tab === 'settings'} className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>Настройки</button>
      </div>

      {tab === 'overview' && (
        <div className="org-overview">
          <div className="org-overview-stats">
            <div><strong>{members.length}</strong><span>участников</span></div>
            <div><strong>{workspace.vaultsCount ?? 0}</strong><span>{TERMS.repositoryPluralGenitive}</span></div>
            <div><strong>{ROLE_LABELS[workspace.role] ?? workspace.role}</strong><span>ваша роль</span></div>
          </div>
          <div className="org-overview-grid">
            <button className="org-overview-card" onClick={() => setTab('access')}>
              <strong>Доступ к {TERMS.repositoryPluralDative}</strong>
              <span>Политики видимости и индивидуальные доступы</span>
            </button>
            <button className="org-overview-card" onClick={() => setTab('members')}>
              <strong>Участники</strong>
              <span>Приглашения, роли и состав {TERMS.organizationGenitive}</span>
            </button>
            <button className="org-overview-card" onClick={() => setTab('departments')}>
              <strong>Отделы</strong>
              <span>Группы участников и доступ к {TERMS.repositoryPluralDative}</span>
            </button>
          </div>
        </div>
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

      {tab === 'members' && (
        <>
          {canManage && (
            <section className="members-invite">
              <div className="members-section-title">Пригласить</div>
              <div className="members-invite-row">
                <input
                  className="members-invite-email"
                  type="email"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  placeholder="Почта (необязательно)"
                  aria-label="Почта приглашаемого"
                />
                <select value={inviteRole} onChange={(event) => setInviteRole(event.target.value as typeof inviteRole)} aria-label="Роль приглашаемого">
                  <option value="editor">Редактор</option>
                  <option value="viewer">Читатель</option>
                  <option value="admin">Администратор</option>
                </select>
                <button className="btn primary" onClick={() => void createInvite()} disabled={inviteBusy}>
                  {inviteBusy && <IconSpinner className="spin" />}
                  {inviteEmail.trim() ? 'Пригласить' : 'Создать ссылку'}
                </button>
              </div>
              {invitation && (
                <div className="members-link">
                  <input readOnly value={inviteLink} onFocus={(event) => event.target.select()} aria-label="Ссылка-приглашение" />
                  <button className="btn" onClick={() => void copyLink()}>Копировать</button>
                  {invitation.mail?.sent ? (
                    <small className="members-mail-status ok">
                      Письмо отправлено на {invitation.email}. Ссылка ниже — на случай, если письмо не дойдёт.
                    </small>
                  ) : invitation.mail?.reason === 'not_configured' ? (
                    <small className="members-mail-status">
                      Почта не настроена — передайте ссылку вручную.
                    </small>
                  ) : invitation.mail?.reason === 'failed' ? (
                    <small className="members-mail-status error">
                      Не удалось отправить письмо{invitation.mail.error ? `: ${invitation.mail.error}` : ''}. Скопируйте ссылку и передайте вручную.
                    </small>
                  ) : (
                    <small>Одноразовая ссылка, действует 7 дней.</small>
                  )}
                </div>
              )}
            </section>
          )}

          {canManage && pending.length > 0 && (
            <section className="members-list pending-invites">
              <div className="members-section-title">Ожидают ответа</div>
              {pending.map((item) => (
                <div className="member-row pending-invite-row" key={item.id}>
                  <span className="member-avatar pending-invite-avatar">✉</span>
                  <span className="member-main">
                    <strong>{item.email ?? 'Без адреса'}</strong>
                    <small>
                      {item.email ? 'Письмо-приглашение' : 'Ссылка передана вручную'} · до {formatDateTime(item.expiresAt)}
                      {resentId === item.id && (
                        <span className="pending-invite-sent"> · отправлено повторно</span>
                      )}
                    </small>
                  </span>
                  <span className="member-role-label">{ROLE_LABELS[item.role] ?? item.role}</span>
                  {item.email && (
                    <button
                      className="icon-btn pending-invite-resend"
                      onClick={() => void resendPendingInvitation(item)}
                      disabled={resendingId === item.id || revokingId === item.id}
                      title={`Отправить приглашение повторно на ${item.email}`}
                      aria-label={`Отправить приглашение повторно для ${item.email}`}
                    >
                      {resendingId === item.id ? <IconSpinner className="spin" /> : '↻'}
                    </button>
                  )}
                  <button
                    className="icon-btn member-remove pending-invite-revoke"
                    onClick={() => void revokePendingInvitation(item)}
                    disabled={revokingId === item.id || resendingId === item.id}
                    title="Отозвать приглашение"
                    aria-label={`Отозвать приглашение${item.email ? ` для ${item.email}` : ''}`}
                  >
                    ×
                  </button>
                </div>
              ))}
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
                      onChange={(event) => void changeRole(member, event.target.value as 'admin' | 'editor' | 'viewer')}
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
                    <button className="icon-btn member-remove" onClick={() => setRemoveTarget(member)} title={`Удалить из ${TERMS.organizationGenitive}`} aria-label={`Удалить ${member.name}`}>×</button>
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

      {tab === 'settings' && (
        canManage ? (
          <section className="org-danger">
            <div className="members-section-title">Удаление {TERMS.organizationGenitive}</div>
            <p>Будут удалены участники, приглашения, настройки и все {TERMS.repositoryPlural} {TERMS.organizationGenitive}. Действие необратимо; git-история удалённых {TERMS.repositoryPluralGenitive} также будет удалена.</p>
            <div className="members-invite-row">
              <input
                value={deleteConfirm}
                onChange={(event) => setDeleteConfirm(event.target.value)}
                placeholder={workspace.name}
                aria-label={`Название ${TERMS.organizationGenitive} для подтверждения`}
              />
              <button className="btn danger" disabled={deleteBusy || deleteConfirm.trim() !== workspace.name} onClick={() => void deleteOrganization()}>
                {deleteBusy ? <IconSpinner className="spin" /> : null}
                Удалить {TERMS.organizationAccusative}
              </button>
            </div>
          </section>
        ) : (
          <p className="settings-hint">Управление настройками доступно владельцу и администратору {TERMS.organizationGenitive}.</p>
        )
      )}

      {removeTarget && (
        <ConfirmDialog
          title="Удалить участника?"
          message={`${removeTarget.name} потеряет доступ к ${TERMS.organizationGenitive} «${workspace.name}».`}
          confirmLabel="Удалить участника"
          danger
          onClose={() => setRemoveTarget(null)}
          onConfirm={() => removeMember(removeTarget)}
        />
      )}
    </>
  );

  if (isPage) {
    return <section className="org-admin-page">{header}{body}</section>;
  }

  return (
    <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="modal workspace-members" role="dialog" aria-modal="true" aria-label={`Участники ${TERMS.organizationGenitive}`}>
        {header}
        {body}
      </div>
    </div>
  );
}
