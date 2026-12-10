import { useCallback, useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { VaultAccessInfo, VaultMember } from '../types';
import { IconSpinner, PlusIcon, XIcon } from '../icons';
import { AvatarContent } from './AvatarContent';
import { Modal } from './Modal';
import { InvitationSection } from './InvitationSection';
import { TERMS } from '../i18n';

type Props = {
  vaultId: string;
  onClose: () => void;
  onSaved?: (accessMode: 'workspace' | 'restricted') => void;
};

const ROLE_LABELS: Record<string, string> = {
  admin: 'Администратор',
  editor: 'Редактор',
  commenter: 'Комментатор',
  viewer: 'Читатель',
};

export function VaultAccessDialog({ vaultId, onClose, onSaved }: Props) {
  const [info, setInfo] = useState<VaultAccessInfo | null>(null);
  const [accessMode, setAccessMode] = useState<'workspace' | 'restricted'>('workspace');
  const [departmentId, setDepartmentId] = useState('');
  const [members, setMembers] = useState<VaultMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [addUserId, setAddUserId] = useState('');
  const [addRole, setAddRole] = useState<'admin' | 'editor' | 'commenter' | 'viewer'>('viewer');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.vaultAccess(vaultId);
      setInfo(response);
      setAccessMode(response.vault.accessMode);
      setDepartmentId(response.vault.departmentId ?? '');
      setMembers(response.members);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [vaultId]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  useEffect(() => {
    void load();
  }, [load]);

  function addMember() {
    if (!addUserId || members.some((member) => member.userId === addUserId)) return;
    const user = info?.workspaceMembers.find((member) => member.id === addUserId);
    if (!user) return;
    setMembers((current) => [
      ...current,
      {
        userId: user.id,
        name: user.name,
        email: user.email,
        avatarUpdatedAt: user.avatarUpdatedAt,
        role: addRole,
      },
    ]);
    setAddUserId('');
  }

  function changeRole(userId: string, role: VaultMember['role']) {
    setMembers((current) =>
      current.map((member) => (member.userId === userId ? { ...member, role } : member)),
    );
  }

  async function save() {
    if (!info || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await api.saveVaultAccess(vaultId, {
        accessMode,
        departmentId: departmentId || null,
        members: accessMode === 'restricted'
          ? members.map((member) => ({ userId: member.userId, role: member.role }))
          : [],
      });
      setNotice('Доступ сохранён');
      onSaved?.(accessMode);
      await load();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSaving(false);
    }
  }

  const availableMembers =
    info?.workspaceMembers.filter(
      (member) => !members.some((item) => item.userId === member.id),
    ) ?? [];

  return (
    <Modal ariaLabel={`Доступ к ${TERMS.repositoryDative}`} onClose={onClose} className="vault-access">
        <div className="modal-head">
          <div>
            <h2>Доступ к {TERMS.repositoryDative}</h2>
            <p>{info?.vault.name ?? 'Настройки доступа'}</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Закрыть"><XIcon /></button>
        </div>

        {error && <div className="form-error settings-error">{error}</div>}
        {notice && <div className="settings-notice">{notice}</div>}

        {loading ? (
          <div className="settings-loading"><IconSpinner className="spin" /> Загружаю доступ…</div>
        ) : info ? (
          <>
            <section className="settings-section">
              <h3>Кто видит {TERMS.repositoryLower}</h3>
              {info.vault.workspaceKind === 'personal' ? (
                <p className="settings-hint">
                  Это личное {TERMS.spaceLower}. Доступ есть только у владельца.
                </p>
              ) : (
              <div className="access-choice">
                <button
                  className={accessMode === 'workspace' ? 'active' : ''}
                  onClick={() => setAccessMode('workspace')}
                  disabled={!info.canManageWorkspace}
                  aria-pressed={accessMode === 'workspace'}
                >
                  <strong>Вся {TERMS.organizationLower}</strong>
                  <span>Все участники {TERMS.organizationGenitive} получают доступ по своим ролям.</span>
                </button>
                <button
                  className={accessMode === 'restricted' ? 'active' : ''}
                  onClick={() => setAccessMode('restricted')}
                  aria-pressed={accessMode === 'restricted'}
                >
                  <strong>Только выбранные</strong>
                  <span>Доступ получают участники отдела и приглашённые в {TERMS.repositoryLower}.</span>
                </button>
              </div>
              )}
              {!info.canManageWorkspace && (
                <p className="settings-hint">
                  Открыть {TERMS.repositoryLower} всей {TERMS.organizationGenitive} может только администратор {TERMS.organizationGenitive}.
                </p>
              )}
            </section>

            {accessMode === 'restricted' && (
              <section className="settings-section">
                <h3>Отдел</h3>
                <p className="settings-hint">
                  Участники выбранного отдела получают доступ к vault. Руководитель отдела
                  получает права администратора vault.
                </p>
                <select
                  className="access-select"
                  value={departmentId}
                  onChange={(event) => setDepartmentId(event.target.value)}
                >
                  <option value="">Без отдела</option>
                  {info.departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </select>

                <h3 className="settings-subhead">Индивидуальный доступ</h3>
                {members.length === 0 ? (
                  <p className="settings-hint">Отдельных участников пока нет.</p>
                ) : (
                  members.map((member) => (
                    <div className="member-row" key={member.userId}>
                      <span className="member-avatar">
                        <AvatarContent person={member} />
                      </span>
                      <span className="member-main">
                        <strong>{member.name}</strong>
                        <small>{member.email}</small>
                      </span>
                      <select
                        className="member-role"
                        value={member.role}
                        onChange={(event) =>
                          changeRole(member.userId, event.target.value as VaultMember['role'])
                        }
                        aria-label={`Роль ${member.name}`}
                      >
                        <option value="admin">Администратор</option>
                        <option value="editor">Редактор</option>
                        <option value="commenter">Комментатор</option>
                        <option value="viewer">Читатель</option>
                      </select>
                      <button
                        className="icon-btn member-remove"
                        onClick={() =>
                          setMembers((current) =>
                            current.filter((item) => item.userId !== member.userId),
                          )
                        }
                        title="Убрать доступ"
                        aria-label={`Убрать доступ ${member.name}`}
                      >
                        ×
                      </button>
                    </div>
                  ))
                )}

                {members.length === 0 && !departmentId && (
                  <p className="settings-hint access-warning">
                    {TERMS.repository} будет доступен только администраторам {TERMS.organizationGenitive}. Добавьте себя или
                    выберите отдел, чтобы не потерять доступ.
                  </p>
                )}

                <div className="department-add">
                  <select
                    value={addUserId}
                    onChange={(event) => setAddUserId(event.target.value)}
                    aria-label={`Участник ${TERMS.organizationGenitive}`}
                  >
                    <option value="">Добавить участника…</option>
                    {availableMembers.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name} · {member.email}
                      </option>
                    ))}
                  </select>
                  <select
                    value={addRole}
                    onChange={(event) =>
                      setAddRole(
                        event.target.value as 'admin' | 'editor' | 'commenter' | 'viewer',
                      )
                    }
                    aria-label={`Роль в ${TERMS.repositoryPlural}`}
                  >
                    <option value="admin">Администратор</option>
                    <option value="editor">Редактор</option>
                    <option value="commenter">Комментатор</option>
                    <option value="viewer">Читатель</option>
                  </select>
                  <button className="btn" onClick={addMember} disabled={!addUserId}>
                    <PlusIcon /> Добавить
                  </button>
                </div>

                <InvitationSection
                  workspaceId={info.vault.workspaceId}
                  scope={{ kind: 'vault', id: info.vault.id, name: info.vault.name }}
                  roles={[
                    { value: 'admin', label: 'Администратор' },
                    { value: 'editor', label: 'Редактор' },
                    { value: 'commenter', label: 'Комментатор' },
                    { value: 'viewer', label: 'Читатель' },
                  ]}
                  defaultRole="viewer"
                />
              </section>
            )}

            <div className="vault-access-actions">
              <span className="settings-hint">
                {accessMode === 'workspace'
                  ? `Доступ наследуется от роли в ${TERMS.organizationGenitive}.`
                  : `Индивидуальный доступ: ${members.length} · отдел: ${
                      info.departments.find((item) => item.id === departmentId)?.name ?? 'нет'
                    }`}
              </span>
              <button className="btn" onClick={onClose}>Отмена</button>
              <button className="btn primary" onClick={() => void save()} disabled={saving}>
                {saving && <IconSpinner className="spin" />}
                Сохранить
              </button>
            </div>
          </>
        ) : null}
    </Modal>
  );
}
