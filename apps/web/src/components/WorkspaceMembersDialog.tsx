import { useCallback, useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { PendingInvitation, Workspace, WorkspaceInvitation, WorkspaceMember } from '../types';
import { formatDateTime, initials, pluralRu } from '../utils';
import {
  ClockIcon,
  ColumnsIcon,
  GearIcon,
  IconSpinner,
  LockIcon,
  MailIcon,
  PanelIcon,
  PlusIcon,
  RefreshIcon,
  ServerIcon,
  UsersIcon,
  XIcon,
} from '../icons';
import { DepartmentsPanel } from './DepartmentsPanel';
import { AccessPoliciesPanel } from './AccessPoliciesPanel';
import { AvatarContent } from './AvatarContent';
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
  const vaultsCount = workspace.vaultsCount ?? 0;
  const inviteCount = canManage ? pending.length : 0;
  const roleLabel = ROLE_LABELS[workspace.role] ?? workspace.role;
  const railButton = (value: Tab) => (tab === value ? 'admin-rail-btn active' : 'admin-rail-btn');
  const invitationsHint = inviteCount === 0
    ? 'Приглашений нет'
    : inviteCount === 1
      ? '1 приглашение ожидает ответа'
      : `${inviteCount} ${pluralRu(inviteCount, 'приглашение', 'приглашения', 'приглашений')} ожидают ответа`;
  const membersLabel = pluralRu(members.length, 'участник', 'участника', 'участников');
  const vaultsLabel = pluralRu(vaultsCount, TERMS.repositoryLower, TERMS.repositoryGenitive, TERMS.repositoryPluralGenitive);

  const modalHeader = (
    <div className="modal-head">
      <div>
        <h2>Администрирование {TERMS.organizationGenitive}</h2>
        <p>{workspace.name} · {members.length} {membersLabel}</p>
      </div>
      <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><XIcon /></button>
    </div>
  );

  const hero = (
    <header className="admin-hero">
      <div className="admin-hero-main">
        <button className="admin-back" onClick={onClose}>← Назад</button>
        <div className="admin-eyebrow">
          <span className="admin-dot" />
          {workspace.kind === 'organization' ? 'Организация' : 'Личное пространство'} · {roleLabel}
        </div>
        <h1>Администрирование {TERMS.organizationGenitive}</h1>
        <p>{workspace.name} · {members.length} {membersLabel} · {vaultsCount} {vaultsLabel}</p>
      </div>
      <div className="admin-hero-tools">
        {canManage && (
          <button className="btn primary" onClick={() => setTab('members')}>
            <PlusIcon /> Пригласить
          </button>
        )}
        <button className="btn" onClick={() => void load()} disabled={loading}>
          <RefreshIcon /> Обновить
        </button>
        <details className="admin-more">
          <summary className="icon-btn" aria-label="Ещё действия">
            <span aria-hidden="true">⋯</span>
          </summary>
          <div className="admin-more-menu">
            <button className="menu-item" onClick={onConnectVault}>
              <PlusIcon /> Новый {TERMS.repositoryLower}
            </button>
          </div>
        </details>
      </div>
    </header>
  );

  const rail = (
    <aside className="admin-rail" aria-label={`Разделы администрирования ${TERMS.organizationGenitive}`}>
      <div className="admin-rail-label">Обзор</div>
      <button
        type="button"
        className={railButton('overview')}
        aria-current={tab === 'overview' ? 'page' : undefined}
        onClick={() => setTab('overview')}
      >
        <PanelIcon /> Обзор
      </button>
      <button
        type="button"
        className={railButton('access')}
        aria-current={tab === 'access' ? 'page' : undefined}
        onClick={() => setTab('access')}
      >
        <LockIcon /> Доступ
      </button>
      <button
        type="button"
        className={railButton('members')}
        aria-current={tab === 'members' ? 'page' : undefined}
        onClick={() => setTab('members')}
      >
        <UsersIcon /> Участники
        <span className="admin-rail-meta" title={`${members.length} ${membersLabel}`}>{members.length}</span>
        {canManage && pending.length > 0 && (
          <span className="admin-rail-status" title={invitationsHint} />
        )}
      </button>
      <button
        type="button"
        className={railButton('departments')}
        aria-current={tab === 'departments' ? 'page' : undefined}
        onClick={() => setTab('departments')}
      >
        <ColumnsIcon /> Отделы
      </button>

      <div className="admin-rail-label">Организация</div>
      <button
        type="button"
        className={railButton('settings')}
        aria-current={tab === 'settings' ? 'page' : undefined}
        onClick={() => setTab('settings')}
      >
        <GearIcon /> Настройки
      </button>

      <div className="admin-rail-foot">
        <span className="admin-rail-tag">{roleLabel}</span>
        <small>{vaultsCount} {vaultsLabel}</small>
      </div>
    </aside>
  );

  const overviewBody = (
    <>
      <div className="admin-metrics org-admin-metrics" aria-label="Сводка">
        <button className="admin-metric accent admin-metric-link" onClick={() => setTab('members')}>
          <span className="admin-metric-top"><UsersIcon /><span className="admin-metric-arrow">↗</span></span>
          <strong>{members.length}</strong>
          <span className="admin-metric-label">{membersLabel}</span>
        </button>
        <div className="admin-metric">
          <span className="admin-metric-top"><ServerIcon /></span>
          <strong>{vaultsCount}</strong>
          <span className="admin-metric-label">{vaultsLabel}</span>
        </div>
        <button className="admin-metric admin-metric-link" onClick={() => setTab('members')}>
          <span className="admin-metric-top"><MailIcon /><span className="admin-metric-arrow">↗</span></span>
          <strong>{inviteCount}</strong>
          <span className="admin-metric-label">
            {pluralRu(inviteCount, 'приглашение', 'приглашения', 'приглашений')}
          </span>
        </button>
      </div>

      <div className="admin-overview-grid">
        <section className="admin-panel">
          <div className="admin-panel-head">
            <h2>Участники</h2>
            <button className="admin-text-link" onClick={() => setTab('members')}>Все</button>
          </div>
          {loading ? (
            <div className="settings-loading"><IconSpinner className="spin" /> Загружаю…</div>
          ) : members.length === 0 ? (
            <div className="admin-empty">
              <strong>В {TERMS.organizationGenitive} пока только вы</strong>
              <p>Пригласите коллег — ссылка действует 7 дней.</p>
            </div>
          ) : (
            <>
              <div className="admin-table-wrap">
                <table className="admin-org-table">
                  <thead>
                    <tr>
                      <th>Участник</th>
                      <th>Роль</th>
                      <th>Почта</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.slice(0, 6).map((member) => (
                      <tr key={member.id}>
                        <td>
                          <div className="admin-org-cell">
                            <span className="admin-org-mark">{initials(member.name)}</span>
                            <span className="admin-org-text">
                              <strong>{member.name}{member.id === currentUserId ? ' · вы' : ''}</strong>
                            </span>
                          </div>
                        </td>
                        <td><span className={`member-role-label${member.role === 'owner' ? ' owner' : ''}`}>{ROLE_LABELS[member.role] ?? member.role}</span></td>
                        <td><span className="admin-org-text"><small title={member.email}>{member.email}</small></span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="admin-table-foot">
                <span>Показано {Math.min(members.length, 6)} из {members.length}</span>
                {members.length > 6 && (
                  <button className="admin-text-link" onClick={() => setTab('members')}>
                    Ещё {members.length - 6}
                  </button>
                )}
              </div>
            </>
          )}
        </section>

        <div className="admin-stack">
          <section className="admin-panel">
            <div className="admin-panel-head"><h2>Разделы</h2></div>
            <div className="admin-infra-list">
              <button type="button" className="admin-infra-row admin-infra-row-btn" onClick={() => setTab('access')}>
                <span className="admin-infra-icon"><LockIcon /></span>
                <span className="admin-infra-text">
                  <strong>Доступ</strong>
                  <small>Политики видимости {TERMS.repositoryPluralGenitive}</small>
                </span>
                <span className="admin-infra-state">↗</span>
              </button>
              <button type="button" className="admin-infra-row admin-infra-row-btn" onClick={() => setTab('departments')}>
                <span className="admin-infra-icon"><ColumnsIcon /></span>
                <span className="admin-infra-text">
                  <strong>Отделы</strong>
                  <small>Группы участников {TERMS.organizationGenitive}</small>
                </span>
                <span className="admin-infra-state">↗</span>
              </button>
              <button type="button" className="admin-infra-row admin-infra-row-btn" onClick={() => setTab('settings')}>
                <span className="admin-infra-icon"><GearIcon /></span>
                <span className="admin-infra-text">
                  <strong>Настройки</strong>
                  <small>Удаление {TERMS.organizationGenitive}</small>
                </span>
                <span className="admin-infra-state">↗</span>
              </button>
            </div>
          </section>

          <section className="admin-panel">
            <div className="admin-panel-head">
              <h2>Приглашения</h2>
              {inviteCount > 0 && (
                <span className="admin-attention" title={invitationsHint}>
                  <span className="admin-dot warn" /> {inviteCount}
                </span>
              )}
            </div>
            <div className="admin-backup-body">
              <div className="admin-backup-line">
                <strong>{inviteCount}</strong>
                <span>{inviteCount > 0 ? 'ожидают ответа' : 'все приняты'}</span>
              </div>
              <div className="admin-backup-note">
                <ClockIcon />
                {pending[0]
                  ? `Ближайшее истекает ${formatDateTime(pending[0].expiresAt)}`
                  : 'Ссылки действуют 7 дней'}
              </div>
              {canManage ? (
                <button className="btn admin-backup-btn" onClick={() => setTab('members')}>
                  <UsersIcon /> Открыть участников
                </button>
              ) : (
                <p className="settings-hint">
                  Приглашать могут владелец и администратор {TERMS.organizationGenitive}.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    </>
  );

  const tabContent = (
    <>
      {error && <div className="form-error settings-error">{error}</div>}

      {tab === 'overview' && overviewBody}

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
        <section className="admin-section">
          <div className="admin-section-head">
            <h2>Участники</h2>
            <span className="admin-count">{members.length}</span>
          </div>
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
                  <span className="member-avatar">
                    <AvatarContent person={member} />
                  </span>
                  <span className="member-main">
                    <strong>{member.name}{member.id === currentUserId ? ' · вы' : ''}</strong>
                    <small title={member.email}>{member.email}</small>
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
                    <span className={`member-role-label${member.role === 'owner' ? ' owner' : ''}`}>{ROLE_LABELS[member.role] ?? member.role}</span>
                  )}
                  {canManage && member.role !== 'owner' && (
                    <button className="icon-btn member-remove" onClick={() => setRemoveTarget(member)} title={`Удалить из ${TERMS.organizationGenitive}`} aria-label={`Удалить ${member.name}`}>×</button>
                  )}
                </div>
              ))
            )}
          </section>
        </section>
      )}

      {tab === 'departments' && (
        <DepartmentsPanel workspaceId={workspace.id} members={members} canManage={canManage} />
      )}

      {tab === 'settings' && (
        canManage ? (
          <section className="admin-section">
            <div className="admin-section-head">
              <h2>Настройки {TERMS.organizationGenitive}</h2>
            </div>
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
          </section>
        ) : (
          <section className="admin-section">
            <div className="admin-section-head">
              <h2>Настройки {TERMS.organizationGenitive}</h2>
            </div>
            <p className="settings-hint">Управление настройками доступно владельцу и администратору {TERMS.organizationGenitive}.</p>
          </section>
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
    return (
      <section className="admin-page org-admin-page">
        {hero}
        <div className="admin-shell">
          {rail}
          <div className="admin-content">
            {tabContent}
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="modal workspace-members" role="dialog" aria-modal="true" aria-label={`Участники ${TERMS.organizationGenitive}`}>
        {modalHeader}
        <div className="org-admin-modal-body">
          <div className="org-tabs" role="tablist" aria-label={`Разделы ${TERMS.organizationGenitive}`}>
            <button role="tab" aria-selected={tab === 'overview'} className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>Обзор</button>
            <button role="tab" aria-selected={tab === 'access'} className={tab === 'access' ? 'active' : ''} onClick={() => setTab('access')}>Доступ</button>
            <button role="tab" aria-selected={tab === 'members'} className={tab === 'members' ? 'active' : ''} onClick={() => setTab('members')}>
              Участники
              {canManage && pending.length > 0 && (
                <span className="tab-count" title={invitationsHint}>{pending.length}</span>
              )}
            </button>
            <button role="tab" aria-selected={tab === 'departments'} className={tab === 'departments' ? 'active' : ''} onClick={() => setTab('departments')}>Отделы</button>
            <button role="tab" aria-selected={tab === 'settings'} className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>Настройки</button>
          </div>
          {tabContent}
        </div>
      </div>
    </div>
  );
}
