import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { query } from '../src/db.js';
import {
  acceptInvitation,
  createNote,
  createOrganization,
  createVault,
  inviteMember,
  registerUser,
  startApp,
  type TestUser,
  type Vault,
} from './helpers.js';

let app: FastifyInstance;
let owner: TestUser;
let head: TestUser;
let outsider: TestUser;
let invitee: TestUser;
let vaultInvitee: TestUser;
let workspaceId: string;
let departmentId: string;
let vault: Vault;

async function createDepartment(name: string): Promise<string> {
  const response = await owner.request('POST', `/workspaces/${workspaceId}/departments`, { name });
  expect(response.statusCode).toBe(201);
  return (owner.json(response) as { department: { id: string } }).department.id;
}

async function createScopedInvitation(body: Record<string, unknown>) {
  const response = await owner.request(
    'POST',
    `/workspaces/${workspaceId}/invitations`,
    body,
  );
  expect(response.statusCode).toBe(201);
  return owner.json(response) as {
    token: string;
    role: string;
    scopeRole: string | null;
    departmentId: string | null;
    vaultId: string | null;
    mail: { sent: boolean };
  };
}

async function pending(scope = ''): Promise<
  Array<{
    id: string;
    scopeRole: string | null;
    departmentId: string | null;
    departmentName: string | null;
    vaultId: string | null;
    vaultName: string | null;
  }>
> {
  const response = await owner.request(
    'GET',
    `/workspaces/${workspaceId}/invitations${scope}`,
  );
  expect(response.statusCode).toBe(200);
  return (owner.json(response) as { invitations: any[] }).invitations;
}

beforeAll(async () => {
  app = await startApp();
  owner = await registerUser(app, { name: 'Владелец' });
  head = await registerUser(app, { name: 'Руководитель отдела' });
  outsider = await registerUser(app, { name: 'Посторонний' });
  invitee = await registerUser(app, { name: 'Приглашённый' });
  vaultInvitee = await registerUser(app, { name: 'Приглашённый в репозиторий' });

  const workspace = await createOrganization(owner, 'Приглашения по области');
  workspaceId = workspace.id;

  await acceptInvitation(head, (await inviteMember(owner, workspaceId, 'viewer')).token);
  await acceptInvitation(outsider, (await inviteMember(owner, workspaceId, 'viewer')).token);

  departmentId = await createDepartment('Разработка');
  const addHead = await owner.request('POST', `/departments/${departmentId}/members`, {
    userId: head.userId,
    role: 'head',
  });
  expect(addHead.statusCode).toBe(201);

  vault = await createVault(owner, workspaceId, 'Закрытый репозиторий');
  const restricted = await owner.request('PUT', `/vaults/${vault.id}/access`, {
    accessMode: 'restricted',
    departmentId,
  });
  expect(restricted.statusCode).toBe(200);
});

afterAll(async () => {
  await app.close();
});

describe('scoped invitations', () => {
  it('создаёт приглашение в отдел и выдаёт роль только в этом отделе', async () => {
    const invite = await createScopedInvitation({
      role: 'editor',
      email: `dept.${Date.now()}@example.com`,
      departmentId,
    });
    expect(invite).toMatchObject({
      role: 'viewer',
      scopeRole: 'editor',
      departmentId,
      vaultId: null,
    });

    const scoped = await pending(`?departmentId=${departmentId}`);
    expect(scoped).toHaveLength(1);
    const row = scoped[0];
    expect(row).toMatchObject({
      scopeRole: 'editor',
      departmentId,
      departmentName: 'Разработка',
      vaultId: null,
    });

    const accepted = await invitee.request('POST', `/invitations/${invite.token}/accept`);
    expect(accepted.statusCode).toBe(200);
    expect(invitee.json(accepted).scope).toMatchObject({
      kind: 'department',
      id: departmentId,
      name: 'Разработка',
      role: 'editor',
    });

    const roles = await query<{ dept_role: string; workspace_role: string }>(
      `select dm.role as dept_role, m.role as workspace_role
         from department_members dm
         join memberships m on m.user_id = dm.user_id and m.workspace_id = $2
        where dm.department_id = $1 and dm.user_id = $3`,
      [departmentId, workspaceId, invitee.userId],
    );
    expect(roles.rows[0]).toEqual({ dept_role: 'editor', workspace_role: 'viewer' });

    // Отдел назначен на репозиторий, поэтому редактор отдела открывает его.
    const access = await invitee.request('GET', `/vaults/${vault.id}`);
    expect(access.statusCode).toBe(200);

    expect(await pending()).toHaveLength(0);
  });

  it('создаёт приглашение в репозиторий и выдаёт явную роль в нём', async () => {
    const invite = await createScopedInvitation({
      role: 'commenter',
      vaultId: vault.id,
    });
    expect(invite).toMatchObject({
      role: 'viewer',
      scopeRole: 'commenter',
      departmentId: null,
      vaultId: vault.id,
    });

    const scoped = await pending(`?vaultId=${vault.id}`);
    expect(scoped).toEqual([
      expect.objectContaining({
        scopeRole: 'commenter',
        vaultId: vault.id,
        vaultName: 'Закрытый репозиторий',
      }),
    ]);

    const accepted = await vaultInvitee.request(
      'POST',
      `/invitations/${invite.token}/accept`,
    );
    expect(accepted.statusCode).toBe(200);
    expect(vaultInvitee.json(accepted).scope).toMatchObject({
      kind: 'vault',
      id: vault.id,
      name: 'Закрытый репозиторий',
      role: 'commenter',
    });

    const membership = await query<{ role: string }>(
      'select role from vault_members where vault_id = $1 and user_id = $2',
      [vault.id, vaultInvitee.userId],
    );
    expect(membership.rows[0]?.role).toBe('commenter');
  });

  it('не понижает роль отдела при принятии приглашения в репозиторий', async () => {
    const invite = await createScopedInvitation({
      role: 'viewer',
      vaultId: vault.id,
    });
    const accepted = await invitee.request('POST', `/invitations/${invite.token}/accept`);
    expect(accepted.statusCode).toBe(200);
    expect(invitee.json(accepted).scope).toMatchObject({
      kind: 'vault',
      role: 'viewer',
    });

    // Редактор отдела уже имеет доступ к этому репозиторию. Явная запись
    // «читателя» не должна понизить его эффективную роль.
    const membership = await query<{ role: string }>(
      'select role from vault_members where vault_id = $1 and user_id = $2',
      [vault.id, invitee.userId],
    );
    expect(membership.rows).toHaveLength(0);

    const note = await createNote(invitee, vault.id, {
      title: 'Заметка редактора отдела',
    });
    expect(note.path).toBeTruthy();
  });

  it('не понижает уже выданную роль при повторном принятии', async () => {
    const invite = await createScopedInvitation({
      role: 'viewer',
      departmentId,
    });
    const accepted = await head.request('POST', `/invitations/${invite.token}/accept`);
    expect(accepted.statusCode).toBe(200);

    const role = await query<{ role: string }>(
      'select role from department_members where department_id = $1 and user_id = $2',
      [departmentId, head.userId],
    );
    expect(role.rows[0]?.role).toBe('head');
  });

  it('отдаёт управление приглашениями руководителю отдела, но не постороннему', async () => {
    const invite = await createScopedInvitation({
      role: 'viewer',
      departmentId,
    });
    expect(invite.token).toBeTruthy();

    const headList = await head.request(
      'GET',
      `/workspaces/${workspaceId}/invitations?departmentId=${departmentId}`,
    );
    expect(headList.statusCode).toBe(200);

    const outsiderList = await outsider.request(
      'GET',
      `/workspaces/${workspaceId}/invitations?departmentId=${departmentId}`,
    );
    // Посторонний не состоит в отделе: API отвечает 404, не раскрывая отдел.
    expect(outsiderList.statusCode).toBe(404);

    const outsiderCreate = await outsider.request(
      'POST',
      `/workspaces/${workspaceId}/invitations`,
      { role: 'viewer', departmentId },
    );
    expect(outsiderCreate.statusCode).toBe(404);

    const headCreate = await head.request(
      'POST',
      `/workspaces/${workspaceId}/invitations`,
      { role: 'viewer', departmentId },
    );
    expect(headCreate.statusCode).toBe(201);

    const workspaceList = await outsider.request(
      'GET',
      `/workspaces/${workspaceId}/invitations`,
    );
    expect(workspaceList.statusCode).toBe(403);
  });

  it('отклоняет две области сразу и роль, недоступную для организации', async () => {
    const both = await owner.request('POST', `/workspaces/${workspaceId}/invitations`, {
      role: 'viewer',
      departmentId,
      vaultId: vault.id,
    });
    expect(both.statusCode).toBe(400);
    expect(owner.json(both).code).toBe('validation_error');
    expect(owner.json(both).details.formErrors).toContain(
      'Приглашение может вести только в один отдел или репозиторий',
    );

    const extended = await owner.request('POST', `/workspaces/${workspaceId}/invitations`, {
      role: 'head',
    });
    expect(extended.statusCode).toBe(400);
    expect(owner.json(extended).code).toBe('validation_error');
    expect(owner.json(extended).details.fieldErrors.role).toContain(
      'Для организации доступны роли «Администратор», «Редактор» и «Читатель»',
    );
  });

  it('не позволяет приглашать в отдел другой организации и не считает такие приглашения в счётчике', async () => {
    const otherOwner = await registerUser(app);
    const other = await createOrganization(otherOwner, 'Другая организация');
    const foreignDepartment = await otherOwner.request(
      'POST',
      `/workspaces/${other.id}/departments`,
      { name: 'Чужой отдел' },
    );
    expect(foreignDepartment.statusCode).toBe(201);
    const foreignId = (otherOwner.json(foreignDepartment) as {
      department: { id: string };
    }).department.id;

    const cross = await owner.request('POST', `/workspaces/${workspaceId}/invitations`, {
      role: 'viewer',
      departmentId: foreignId,
    });
    expect(cross.statusCode).toBe(404);
    expect(owner.json(cross).code).toBe('department_not_found');

    const unscoped = await inviteMember(owner, workspaceId, 'editor');
    expect(unscoped.token).toBeTruthy();

    const list = await pending();
    const me = owner.json(await owner.request('GET', '/me')) as {
      workspaces: Array<{ id: string; pendingInvitations: number }>;
    };
    expect(me.workspaces.find((item) => item.id === workspaceId)?.pendingInvitations).toBe(
      list.length,
    );
    expect(list.length).toBeGreaterThan(0);
  });
});
