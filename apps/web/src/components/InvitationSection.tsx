import { useCallback, useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { InvitationRole, PendingInvitation, WorkspaceInvitation } from '../types';
import { IconSpinner } from '../icons';
import { formatDateTime } from '../utils';
import { TERMS } from '../i18n';

export type InvitationScopeTarget = {
  kind: 'department' | 'vault';
  id: string;
  name: string;
};

type RoleOption = {
  value: InvitationRole;
  label: string;
};

type Props = {
  workspaceId: string;
  scope: InvitationScopeTarget;
  roles: RoleOption[];
  defaultRole: InvitationRole;
  onCountChange?: (count: number) => void;
};

/**
 * Composer and pending list for invitations that grant access to a single
 * department or repository. The organization-wide composer stays in
 * WorkspaceMembersDialog.
 */
export function InvitationSection({
  workspaceId,
  scope,
  roles,
  defaultRole,
  onCountChange,
}: Props) {
  const [pending, setPending] = useState<PendingInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<InvitationRole>(defaultRole);
  const [email, setEmail] = useState('');
  const [invitation, setInvitation] = useState<WorkspaceInvitation | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [resentId, setResentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const scopeParam =
    scope.kind === 'department'
      ? { departmentId: scope.id }
      : { vaultId: scope.id };

  const loadPending = useCallback(async () => {
    try {
      const response = await api.workspaceInvitations(workspaceId, scopeParam);
      setPending(Array.isArray(response.invitations) ? response.invitations : []);
    } catch (err) {
      setError(describeError(err));
      setPending([]);
    } finally {
      setLoading(false);
    }
    // scopeParam is derived from props that already identify the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, scope.kind, scope.id]);

  useEffect(() => {
    setLoading(true);
    setInvitation(null);
    setCopied(false);
    void loadPending();
  }, [loadPending]);

  useEffect(() => {
    onCountChange?.(pending.length);
  }, [onCountChange, pending.length]);

  const roleLabels = Object.fromEntries(roles.map((item) => [item.value, item.label]));
  const titleTarget =
    scope.kind === 'department'
      ? `отдел «${scope.name}»`
      : `${TERMS.repositoryAccusative} «${scope.name}»`;
  const inviteLink = invitation ? `${window.location.origin}${invitation.path}` : '';

  async function createInvite() {
    if (busy) return;
    const cleanEmail = email.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Укажите корректный адрес почты');
      return;
    }
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      setInvitation(
        await api.inviteToWorkspace(workspaceId, role, cleanEmail || undefined, scopeParam),
      );
      setEmail('');
      setResentId(null);
      await loadPending();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function revokePending(item: PendingInvitation) {
    if (revokingId || resendingId) return;
    setRevokingId(item.id);
    setError(null);
    try {
      await api.revokeWorkspaceInvitation(workspaceId, item.id);
      setPending((current) => current.filter((entry) => entry.id !== item.id));
      if (resentId === item.id) setResentId(null);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setRevokingId(null);
    }
  }

  async function resendPending(item: PendingInvitation) {
    if (!item.email || revokingId || resendingId) return;
    setResendingId(item.id);
    setError(null);
    setCopied(false);
    try {
      // The response rotates the link, so the manual fallback stays current.
      setInvitation(await api.resendWorkspaceInvitation(workspaceId, item.id));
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
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable; the field stays selectable.
    }
  }

  return (
    <section className="members-invite invite-section">
      <div className="members-section-title">Пригласить в {titleTarget}</div>
      <div className="members-invite-row">
        <input
          className="members-invite-email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="Почта (необязательно)"
          aria-label="Почта приглашаемого"
        />
        <select
          value={role}
          onChange={(event) => setRole(event.target.value as InvitationRole)}
          aria-label="Роль приглашаемого"
        >
          {roles.map((item) => (
            <option key={item.value} value={item.value}>{item.label}</option>
          ))}
        </select>
        <button className="btn primary" onClick={() => void createInvite()} disabled={busy}>
          {busy && <IconSpinner className="spin" />}
          {email.trim() ? 'Пригласить' : 'Создать ссылку'}
        </button>
      </div>
      <p className="settings-hint invite-section-hint">
        Доступ появится только у этого {scope.kind === 'department' ? 'отдела' : TERMS.repositoryGenitive}.
        Ссылка действует 7 дней.
      </p>

      {error && <div className="form-error settings-error">{error}</div>}

      {invitation && (
        <div className="members-link">
          <input
            readOnly
            value={inviteLink}
            onFocus={(event) => event.target.select()}
            aria-label="Ссылка-приглашение"
          />
          <button className="btn" onClick={() => void copyLink()}>
            {copied ? 'Скопировано' : 'Копировать'}
          </button>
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
              Не удалось отправить письмо{invitation.mail.error ? `: ${invitation.mail.error}` : ''}.
              Скопируйте ссылку и передайте вручную.
            </small>
          ) : (
            <small>Одноразовая ссылка, действует 7 дней.</small>
          )}
        </div>
      )}

      {loading ? (
        <div className="settings-loading invite-section-loading">
          <IconSpinner className="spin" /> Загружаю приглашения…
        </div>
      ) : pending.length > 0 ? (
        <div className="members-list pending-invites invite-section-pending">
          <div className="members-section-title">
            Ожидают ответа · {pending.length}
          </div>
          {pending.map((item) => (
            <div className="member-row pending-invite-row" key={item.id}>
              <span className="member-avatar pending-invite-avatar">✉</span>
              <span className="member-main">
                <strong>{item.email ?? 'Без адреса почты'}</strong>
                <small>
                  {item.email ? 'Письмо-приглашение' : 'Ссылка передана вручную'} · до{' '}
                  {formatDateTime(item.expiresAt)}
                  {resentId === item.id && (
                    <span className="pending-invite-sent"> · отправлено повторно</span>
                  )}
                </small>
              </span>
              <span className="member-role-label">
                {roleLabels[item.scopeRole ?? ''] ?? item.scopeRole ?? item.role}
              </span>
              {item.email && (
                <button
                  className="icon-btn pending-invite-resend"
                  onClick={() => void resendPending(item)}
                  disabled={resendingId === item.id || revokingId === item.id}
                  title={`Отправить приглашение повторно на ${item.email}`}
                  aria-label={`Отправить приглашение повторно для ${item.email}`}
                >
                  {resendingId === item.id ? <IconSpinner className="spin" /> : '↻'}
                </button>
              )}
              <button
                className="icon-btn member-remove pending-invite-revoke"
                onClick={() => void revokePending(item)}
                disabled={revokingId === item.id || resendingId === item.id}
                title="Отозвать приглашение"
                aria-label={`Отозвать приглашение${item.email ? ` для ${item.email}` : ''}`}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
