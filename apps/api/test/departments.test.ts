import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  acceptInvitation,
  createOrganization,
  inviteMember,
  registerUser,
  startApp,
  type Client,
} from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await startApp();
});

afterAll(async () => {
  await app.close();
});

type Org = { owner: Client; editor: Client; viewer: Client; workspaceId: string };

async function organization(): Promise<Org> {
  const owner = await registerUser(app);
  const workspace = await createOrganization(owner, 'Отделы');
  const editor = await registerUser(app);
  const viewer = await registerUser(app);
  await acceptInvitation(editor, (await inviteMember(owner, workspace.id, 'editor')).token);
  await acceptInvitation(viewer, (await inviteMember(owner, workspace.id, 'viewer')).token);
  return { owner, editor, viewer, workspaceId: workspace.id };
}

async function createDepartment(
  owner: Client,
  workspaceId: string,
  name: string,
  description = '',
): Promise<{ id: string; name: string }> {
  const response = await owner.request('POST', `/workspaces/${workspaceId}/departments`, {
    name,
    description,
  });
  expect(response.statusCode).toBe(201);
  return owner.json(response).department;
}

describe('departments', () => {
  it('создаёт отдел, показывает его участникам и запрещает дубликаты', async () => {
    const { owner, editor, viewer, workspaceId } = await organization();

    const department = await createDepartment(owner, workspaceId, 'Разработка', 'Пишет код');
    expect(department).toMatchObject({ name: 'Разработка' });

    for (const member of [editor, viewer]) {
      const list = await member.request('GET', `/workspaces/${workspaceId}/departments`);
      expect(list.statusCode).toBe(200);
      expect(member.json(list).departments).toEqual([
        expect.objectContaining({ id: department.id, name: 'Разработка', description: 'Пишет код' }),
      ]);
    }

    const forbidden = await editor.request('POST', `/workspaces/${workspaceId}/departments`, {
      name: 'Дизайн',
    });
    expect(forbidden.statusCode).toBe(403);
    expect(editor.json(forbidden).code).toBe('forbidden');

    const duplicate = await owner.request('POST', `/workspaces/${workspaceId}/departments`, {
      name: 'разработка',
    });
    expect(duplicate.statusCode).toBe(409);
    expect(owner.json(duplicate).code).toBe('department_exists');

    const empty = await owner.request('POST', `/workspaces/${workspaceId}/departments`, {
      name: '   ',
    });
    expect(empty.statusCode).toBe(400);
    expect(owner.json(empty).code).toBe('validation_error');
  });

  it('руководитель отдела управляет составом, но не может остаться один', async () => {
    const { owner, editor, viewer, workspaceId } = await organization();
    const department = await createDepartment(owner, workspaceId, 'Платформа');

    const makeHead = await owner.request('POST', `/departments/${department.id}/members`, {
      userId: editor.userId,
      role: 'head',
    });
    expect(makeHead.statusCode).toBe(201);

    const renamed = await editor.request('PATCH', `/departments/${department.id}`, {
      name: 'Платформа и инфраструктура',
      description: 'Ядро',
    });
    expect(renamed.statusCode).toBe(200);
    expect(editor.json(renamed).department.name).toBe('Платформа и инфраструктура');

    const addViewer = await editor.request('POST', `/departments/${department.id}/members`, {
      userId: viewer.userId,
      role: 'editor',
    });
    expect(addViewer.statusCode).toBe(201);

    const members = await editor.request('GET', `/departments/${department.id}/members`);
    expect(members.statusCode).toBe(200);
    expect(editor.json(members).members).toEqual([
      expect.objectContaining({ id: editor.userId, role: 'head' }),
      expect.objectContaining({ id: viewer.userId, role: 'editor' }),
    ]);

    const alone = await editor.request(
      'DELETE',
      `/departments/${department.id}/members/${editor.userId}`,
    );
    expect(alone.statusCode).toBe(409);
    expect(editor.json(alone).code).toBe('last_head');

    const secondHead = await editor.request(
      'PATCH',
      `/departments/${department.id}/members/${viewer.userId}`,
      { role: 'head' },
    );
    expect(secondHead.statusCode).toBe(200);

    const leave = await editor.request(
      'DELETE',
      `/departments/${department.id}/members/${editor.userId}`,
    );
    expect(leave.statusCode).toBe(200);

    const afterLeaving = await editor.request('GET', `/departments/${department.id}/members`);
    expect(afterLeaving.statusCode).toBe(404);
    expect(editor.json(afterLeaving).code).toBe('department_not_found');
  });

  it('проверяет членство в организации и права администратора', async () => {
    const { owner, editor, workspaceId } = await organization();
    const department = await createDepartment(owner, workspaceId, 'Аналитика');
    const outsider = await registerUser(app);

    const notMember = await owner.request('POST', `/departments/${department.id}/members`, {
      userId: outsider.userId,
    });
    expect(notMember.statusCode).toBe(400);
    expect(owner.json(notMember).code).toBe('not_member');

    const unknown = await owner.request(
      'PATCH',
      `/departments/${department.id}/members/${crypto.randomUUID()}`,
      { role: 'editor' },
    );
    expect(unknown.statusCode).toBe(404);
    expect(owner.json(unknown).code).toBe('member_not_found');

    const outsiderMembers = await outsider.request(
      'GET',
      `/departments/${department.id}/members`,
    );
    expect(outsiderMembers.statusCode).toBe(404);

    const added = await owner.request('POST', `/departments/${department.id}/members`, {
      userId: editor.userId,
      role: 'viewer',
    });
    expect(added.statusCode).toBe(201);

    const forbidden = await editor.request('DELETE', `/departments/${department.id}`);
    expect(forbidden.statusCode).toBe(403);
    expect(editor.json(forbidden).code).toBe('forbidden');

    // Workspace admins act as department heads even without a membership row.
    const removed = await owner.request('DELETE', `/departments/${department.id}`);
    expect(removed.statusCode).toBe(200);

    const gone = await owner.request('GET', `/departments/${department.id}/members`);
    expect(gone.statusCode).toBe(404);
    expect(owner.json(gone).code).toBe('department_not_found');
  });
});
