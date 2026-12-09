import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import { one, query } from '../db.js';
import { HttpError, parseInput } from '../http.js';
import {
  logAudit,
  requireDepartmentRole,
  requireUser,
  requireWorkspaceRole,
} from '../auth.js';

const departmentSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название').max(120),
  description: z.string().trim().max(500).default(''),
});

const memberSchema = z.object({
  userId: z.string().uuid(),
  role: z.enum(['head', 'editor', 'viewer']).default('editor'),
});

const roleSchema = z.object({
  role: z.enum(['head', 'editor', 'viewer']),
});

type DepartmentRow = {
  id: string;
  name: string;
  description: string;
  members: number;
  vaults: number;
  createdAt: string;
};

async function departmentById(id: string): Promise<DepartmentRow | null> {
  return one<DepartmentRow>(
    `select d.id, d.name, d.description, d.created_at as "createdAt",
            (select count(*)::int from department_members dm where dm.department_id = d.id) as members,
            (select count(*)::int from vaults v where v.department_id = d.id) as vaults
       from departments d
      where d.id = $1`,
    [id],
  );
}

async function ensureLastHead(departmentId: string, userId: string): Promise<void> {
  const target = await one<{ role: string }>(
    'select role from department_members where department_id = $1 and user_id = $2',
    [departmentId, userId],
  );
  if (target?.role !== 'head') return;
  const heads = await one<{ count: number }>(
    'select count(*)::int as count from department_members where department_id = $1 and role = $2',
    [departmentId, 'head'],
  );
  if ((heads?.count ?? 0) <= 1) {
    throw new HttpError(409, 'В отделе должен остаться хотя бы один руководитель', 'last_head');
  }
}

// SQL-функция lower() зависит от локали базы: под C-локалью кириллица не
// приводится к нижнему регистру, поэтому сравниваем названия в JS.
function normalizeDepartmentName(name: string): string {
  return name.normalize('NFC').toLowerCase();
}

async function departmentNameTaken(
  workspaceId: string,
  name: string,
  exceptId?: string,
): Promise<boolean> {
  const result = await query<{ id: string; name: string }>(
    `select id, name from departments
      where workspace_id = $1${exceptId ? ' and id <> $2' : ''}`,
    exceptId ? [workspaceId, exceptId] : [workspaceId],
  );
  const needle = normalizeDepartmentName(name);
  return result.rows.some((row) => normalizeDepartmentName(row.name) === needle);
}

export default async function departmentRoutes(app: FastifyInstance): Promise<void> {
  app.get('/workspaces/:workspaceId/departments', async (request) => {
    const user = await requireUser(request);
    const { workspaceId } = request.params as { workspaceId: string };
    await requireWorkspaceRole(user.id, workspaceId, 'viewer');
    const result = await query<DepartmentRow>(
      `select d.id, d.name, d.description, d.created_at as "createdAt",
              (select count(*)::int from department_members dm where dm.department_id = d.id) as members,
              (select count(*)::int from vaults v where v.department_id = d.id) as vaults
         from departments d
        where d.workspace_id = $1
        order by d.name asc`,
      [workspaceId],
    );
    return { departments: result.rows };
  });

  app.post('/workspaces/:workspaceId/departments', async (request, reply) => {
    const user = await requireUser(request);
    const { workspaceId } = request.params as { workspaceId: string };
    await requireWorkspaceRole(user.id, workspaceId, 'admin');
    const body = parseInput(departmentSchema, request.body);
    if (await departmentNameTaken(workspaceId, body.name)) {
      throw new HttpError(409, 'Отдел с таким названием уже есть', 'department_exists');
    }

    const id = crypto.randomUUID();
    await query(
      'insert into departments (id, workspace_id, name, description) values ($1, $2, $3, $4)',
      [id, workspaceId, body.name, body.description],
    );
    await logAudit(request, user.id, 'department.create', 'department', {
      name: body.name,
    }, workspaceId);
    return reply.status(201).send({ department: await departmentById(id) });
  });

  app.patch('/departments/:departmentId', async (request) => {
    const user = await requireUser(request);
    const { departmentId } = request.params as { departmentId: string };
    const access = await requireDepartmentRole(user.id, departmentId, 'head');
    const body = parseInput(departmentSchema, request.body);
    if (await departmentNameTaken(access.workspaceId, body.name, departmentId)) {
      throw new HttpError(409, 'Отдел с таким названием уже есть', 'department_exists');
    }

    await query('update departments set name = $1, description = $2 where id = $3', [
      body.name,
      body.description,
      departmentId,
    ]);
    await logAudit(request, user.id, 'department.update', 'department', {
      id: departmentId,
    }, access.workspaceId);
    return { department: await departmentById(departmentId) };
  });

  app.delete('/departments/:departmentId', async (request) => {
    const user = await requireUser(request);
    const { departmentId } = request.params as { departmentId: string };
    const access = await requireDepartmentRole(user.id, departmentId, 'head');
    const department = await one<{ name: string }>(
      'select name from departments where id = $1',
      [departmentId],
    );
    if (!department) throw new HttpError(404, 'Отдел не найден', 'department_not_found');
    await query('delete from departments where id = $1', [departmentId]);
    await logAudit(request, user.id, 'department.delete', 'department', {
      name: department.name,
    }, access.workspaceId);
    return { ok: true };
  });

  app.get('/departments/:departmentId/members', async (request) => {
    const user = await requireUser(request);
    const { departmentId } = request.params as { departmentId: string };
    await requireDepartmentRole(user.id, departmentId, 'viewer');
    const result = await query<{
      id: string;
      name: string;
      email: string;
      role: string;
      avatarUpdatedAt: string | null;
    }>(
      `select u.id, u.name, u.email, dm.role,
              u.avatar_updated_at as "avatarUpdatedAt"
         from department_members dm
         join users u on u.id = dm.user_id
        where dm.department_id = $1
        order by case dm.role when 'head' then 0 when 'editor' then 1 else 2 end, u.name`,
      [departmentId],
    );
    return { members: result.rows };
  });

  app.post('/departments/:departmentId/members', async (request, reply) => {
    const user = await requireUser(request);
    const { departmentId } = request.params as { departmentId: string };
    const access = await requireDepartmentRole(user.id, departmentId, 'head');
    const body = parseInput(memberSchema, request.body);
    const department = await one<{ workspaceId: string }>(
      'select workspace_id as "workspaceId" from departments where id = $1',
      [departmentId],
    );
    if (!department) throw new HttpError(404, 'Отдел не найден', 'department_not_found');
    const member = await one<{ id: string }>(
      'select user_id as id from memberships where workspace_id = $1 and user_id = $2',
      [department.workspaceId, body.userId],
    );
    if (!member) throw new HttpError(400, 'Пользователь не состоит в организации', 'not_member');

    await query(
      `insert into department_members (department_id, user_id, role)
       values ($1, $2, $3)
       on conflict (department_id, user_id) do update set role = excluded.role`,
      [departmentId, body.userId, body.role],
    );
    await logAudit(request, user.id, 'department.member.add', 'department_member', {
      departmentId,
      userId: body.userId,
      role: body.role,
    }, access.workspaceId);
    return reply.status(201).send({ ok: true });
  });

  app.patch('/departments/:departmentId/members/:userId', async (request) => {
    const user = await requireUser(request);
    const { departmentId, userId } = request.params as {
      departmentId: string;
      userId: string;
    };
    const access = await requireDepartmentRole(user.id, departmentId, 'head');
    const body = parseInput(roleSchema, request.body);
    if (body.role !== 'head') await ensureLastHead(departmentId, userId);
    const updated = await query(
      'update department_members set role = $1 where department_id = $2 and user_id = $3',
      [body.role, departmentId, userId],
    );
    if (!updated.rowCount) throw new HttpError(404, 'Участник отдела не найден', 'member_not_found');
    await logAudit(request, user.id, 'department.member.role', 'department_member', {
      departmentId,
      userId,
      role: body.role,
    }, access.workspaceId);
    return { ok: true };
  });

  app.delete('/departments/:departmentId/members/:userId', async (request) => {
    const user = await requireUser(request);
    const { departmentId, userId } = request.params as {
      departmentId: string;
      userId: string;
    };
    const access = await requireDepartmentRole(user.id, departmentId, 'head');
    await ensureLastHead(departmentId, userId);
    const removed = await query(
      'delete from department_members where department_id = $1 and user_id = $2',
      [departmentId, userId],
    );
    if (!removed.rowCount) throw new HttpError(404, 'Участник отдела не найден', 'member_not_found');
    await logAudit(request, user.id, 'department.member.remove', 'department_member', {
      departmentId,
      userId,
    }, access.workspaceId);
    return { ok: true };
  });
}
