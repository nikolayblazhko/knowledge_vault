import { useCallback, useEffect, useState } from 'react';
import { api, describeError } from '../api';
import type { Department, DepartmentMember, WorkspaceMember } from '../types';
import { IconSpinner, PlusIcon } from '../icons';
import { AvatarContent } from './AvatarContent';
import { ConfirmDialog } from './ConfirmDialog';
import { InvitationSection } from './InvitationSection';
import { pluralRu } from '../utils';
import { TERMS } from '../i18n';

type Props = {
  workspaceId: string;
  members: WorkspaceMember[];
  canManage: boolean;
};

const ROLE_LABELS: Record<string, string> = {
  head: 'Руководитель',
  editor: 'Редактор',
  viewer: 'Читатель',
};

export function DepartmentsPanel({ workspaceId, members, canManage }: Props) {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [departmentMembers, setDepartmentMembers] = useState<DepartmentMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [addUserId, setAddUserId] = useState('');
  const [addRole, setAddRole] = useState<'head' | 'editor' | 'viewer'>('editor');
  const [deleteTarget, setDeleteTarget] = useState<Department | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.workspaceDepartments(workspaceId);
      setDepartments(response.departments);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function loadMembers(departmentId: string) {
    setExpanded(departmentId);
    setMembersLoading(true);
    setError(null);
    try {
      const response = await api.departmentMembers(departmentId);
      setDepartmentMembers(response.members);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setMembersLoading(false);
    }
  }

  async function createDepartment() {
    const clean = name.trim();
    if (!clean || creating || !canManage) return;
    setCreating(true);
    setError(null);
    try {
      await api.createDepartment(workspaceId, clean);
      setName('');
      await load();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setCreating(false);
    }
  }

  async function removeDepartment(department: Department) {
    if (!canManage) return;
    setError(null);
    await api.deleteDepartment(department.id);
    if (expanded === department.id) setExpanded(null);
    await load();
  }

  async function addMember() {
    if (!expanded || !addUserId || !canManage) return;
    setError(null);
    try {
      await api.addDepartmentMember(expanded, addUserId, addRole);
      setAddUserId('');
      await Promise.all([load(), loadMembers(expanded)]);
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function changeRole(member: DepartmentMember, role: 'head' | 'editor' | 'viewer') {
    if (!expanded || !canManage) return;
    setError(null);
    try {
      await api.updateDepartmentMember(expanded, member.id, role);
      await loadMembers(expanded);
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function removeMember(member: DepartmentMember) {
    if (!expanded || !canManage) return;
    setError(null);
    try {
      await api.removeDepartmentMember(expanded, member.id);
      await loadMembers(expanded);
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  const activeDepartment = departments.find((department) => department.id === expanded);
  const availableMembers = members.filter(
    (member) => !departmentMembers.some((item) => item.id === member.id),
  );

  return (
    <section className="departments-panel">
      {error && <div className="form-error settings-error">{error}</div>}

      {canManage && (
        <div className="department-create">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Название нового отдела"
            maxLength={120}
          />
          <button
            className="btn primary"
            onClick={() => void createDepartment()}
            disabled={creating || !name.trim()}
          >
            {creating ? <IconSpinner className="spin" /> : <PlusIcon />}
            Создать
          </button>
        </div>
      )}

      {loading ? (
        <div className="settings-loading"><IconSpinner className="spin" /> Загружаю отделы…</div>
      ) : departments.length === 0 ? (
        <div className="system-empty">
          <strong>Отделов пока нет</strong>
          <p>Создайте отдел, чтобы группировать участников и приватные {TERMS.repositoryPlural}.</p>
        </div>
      ) : (
        <div className="department-list">
          {departments.map((department) => (
            <div className="department-card" key={department.id}>
              <div className="department-row">
                <button
                  className="department-toggle"
                  onClick={() =>
                    expanded === department.id
                      ? setExpanded(null)
                      : void loadMembers(department.id)
                  }
                  aria-expanded={expanded === department.id}
                >
                  <span>{expanded === department.id ? '▾' : '▸'}</span>
                  <strong>{department.name}</strong>
                  <small>
                    {department.members}{' '}
                    {pluralRu(department.members, 'участник', 'участника', 'участников')} ·{' '}
                    {department.vaults}{' '}
                    {pluralRu(department.vaults, TERMS.repositoryLower, TERMS.repositoryGenitive, TERMS.repositoryPluralGenitive)}
                  </small>
                </button>
                {canManage && (
                  <button
                    className="icon-btn member-remove"
                    onClick={() => setDeleteTarget(department)}
                    title="Удалить отдел"
                    aria-label={`Удалить отдел ${department.name}`}
                  >
                    ×
                  </button>
                )}
              </div>

              {expanded === department.id && (
                <div className="department-body">
                  {department.description && (
                    <p className="settings-hint">{department.description}</p>
                  )}
                  {membersLoading ? (
                    <div className="settings-loading">
                      <IconSpinner className="spin" /> Загружаю участников…
                    </div>
                  ) : (
                    <>
                      {departmentMembers.map((member) => (
                        <div className="member-row" key={member.id}>
                          <span className="member-avatar">
                            <AvatarContent person={member} />
                          </span>
                          <span className="member-main">
                            <strong>{member.name}</strong>
                            <small title={member.email}>{member.email}</small>
                          </span>
                          {canManage ? (
                            <select
                              className="member-role"
                              value={member.role}
                              onChange={(event) =>
                                void changeRole(
                                  member,
                                  event.target.value as 'head' | 'editor' | 'viewer',
                                )
                              }
                              aria-label={`Роль ${member.name}`}
                            >
                              <option value="head">Руководитель</option>
                              <option value="editor">Редактор</option>
                              <option value="viewer">Читатель</option>
                            </select>
                          ) : (
                            <span className="member-role-label">
                              {ROLE_LABELS[member.role] ?? member.role}
                            </span>
                          )}
                          {canManage && (
                            <button
                              className="icon-btn member-remove"
                              onClick={() => void removeMember(member)}
                              title="Убрать из отдела"
                              aria-label={`Убрать ${member.name} из отдела`}
                            >
                              ×
                            </button>
                          )}
                        </div>
                      ))}

                      {canManage && (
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
                              setAddRole(event.target.value as 'head' | 'editor' | 'viewer')
                            }
                            aria-label="Роль в отделе"
                          >
                            <option value="head">Руководитель</option>
                            <option value="editor">Редактор</option>
                            <option value="viewer">Читатель</option>
                          </select>
                          <button className="btn" onClick={() => void addMember()} disabled={!addUserId}>
                            Добавить
                          </button>
                        </div>
                      )}

                      {departmentMembers.length === 0 && (
                        <p className="settings-hint">
                          В отделе пока нет участников
                          {activeDepartment ? ` «${activeDepartment.name}»` : ''}.
                        </p>
                      )}

                      {canManage && (
                        <InvitationSection
                          key={department.id}
                          workspaceId={workspaceId}
                          scope={{ kind: 'department', id: department.id, name: department.name }}
                          roles={[
                            { value: 'head', label: 'Руководитель' },
                            { value: 'editor', label: 'Редактор' },
                            { value: 'viewer', label: 'Читатель' },
                          ]}
                          defaultRole="editor"
                        />
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Удалить отдел?"
          message={`Отдел «${deleteTarget.name}» будет удалён. ${TERMS.repositoryPluralCapital} останутся в ${TERMS.organizationGenitive}.`}
          confirmLabel="Удалить отдел"
          danger
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => removeDepartment(deleteTarget)}
        />
      )}
    </section>
  );
}
