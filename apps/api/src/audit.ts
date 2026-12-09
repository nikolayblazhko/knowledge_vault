import { query } from './db.js';
import type { FastifyBaseLogger } from 'fastify';

const SECRET_KEY = /pass(word)?|secret|token|hash|api[-_]?key|private[-_]?key/i;
const MAX_STRING = 500;
const MAX_ARRAY = 20;
const MAX_DEPTH = 3;

function truncate(value: string): string {
  return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
}

/**
 * Audit metadata is written by feature code, not by an allowlist, so the
 * viewer scrubs anything that looks like a credential and caps the payload.
 */
export function sanitizeAuditMeta(meta: unknown, depth = 0): Record<string, unknown> {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta) || depth > MAX_DEPTH) {
    return {};
  }
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta as Record<string, unknown>)) {
    if (SECRET_KEY.test(key)) {
      result[key] = '[скрыто]';
      continue;
    }
    if (typeof value === 'string') {
      result[key] = truncate(value);
      continue;
    }
    if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
      result[key] = value;
      continue;
    }
    if (Array.isArray(value)) {
      result[key] = value
        .slice(0, MAX_ARRAY)
        .map((item) => (typeof item === 'string' ? truncate(item) : sanitizeAuditMeta(item, depth + 1)));
      continue;
    }
    result[key] = sanitizeAuditMeta(value, depth + 1);
  }
  return result;
}

export type AuditFilters = {
  cursor?: string;
  limit: number;
  action?: string;
  actorId?: string;
  workspaceId?: string;
  from?: string;
  to?: string;
  search?: string;
};

export type AuditEntry = {
  id: string;
  action: string;
  entity: string | null;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  workspaceId: string | null;
  workspaceName: string | null;
  ip: string | null;
  ua: string | null;
  meta: Record<string, unknown>;
  createdAt: string;
};

export type AuditRecord = {
  actorId: string | null;
  action: string;
  entity: string;
  meta?: Record<string, unknown>;
  workspaceId?: string | null;
  ip?: string | null;
  ua?: string | null;
  log?: FastifyBaseLogger;
};

/**
 * Writes a single audit row. Unlike logAudit() it does not require an HTTP
 * request, so background jobs (for example the backup scheduler) can log
 * events with a null actor and no client address.
 */
export async function recordAudit(entry: AuditRecord): Promise<void> {
  await query(
    `insert into audit_log (workspace_id, actor_id, action, entity, meta, ip, ua)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [
      entry.workspaceId ?? null,
      entry.actorId,
      entry.action,
      entry.entity,
      JSON.stringify(entry.meta ?? {}),
      entry.ip ?? null,
      entry.ua ?? null,
    ],
  ).catch((error) => {
    entry.log?.warn({ err: error }, 'audit log write failed');
  });
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

export async function listAuditEntries(
  filters: AuditFilters,
): Promise<{ items: AuditEntry[]; nextCursor: string | null }> {
  const params: unknown[] = [];
  const where: string[] = [];

  const param = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };

  if (filters.cursor) {
    where.push(`a.id < ${param(filters.cursor)}::bigint`);
  }
  if (filters.action) {
    where.push(`a.action like ${param(`${escapeLike(filters.action)}%`)} escape '\\'`);
  }
  if (filters.actorId) {
    where.push(`a.actor_id = ${param(filters.actorId)}`);
  }
  if (filters.workspaceId) {
    where.push(`a.workspace_id = ${param(filters.workspaceId)}`);
  }
  if (filters.from) {
    where.push(`a.created_at >= ${param(filters.from)}::date`);
  }
  if (filters.to) {
    where.push(`a.created_at < (${param(filters.to)}::date + interval '1 day')`);
  }
  if (filters.search) {
    const pattern = `%${escapeLike(filters.search)}%`;
    where.push(
      `(a.action ilike ${param(pattern)} escape '\\'
        or coalesce(a.entity, '') ilike ${param(pattern)} escape '\\'
        or a.meta::text ilike ${param(pattern)} escape '\\')`,
    );
  }

  const limit = filters.limit + 1;
  const result = await query<{
    id: string;
    action: string;
    entity: string | null;
    actorId: string | null;
    actorName: string | null;
    actorEmail: string | null;
    workspaceId: string | null;
    workspaceName: string | null;
    ip: string | null;
    ua: string | null;
    meta: Record<string, unknown> | null;
    createdAt: string;
  }>(
    `select a.id::text as id,
            a.action,
            a.entity,
            a.actor_id as "actorId",
            actor.name as "actorName",
            actor.email as "actorEmail",
            a.workspace_id as "workspaceId",
            w.name as "workspaceName",
            a.ip,
            a.ua,
            a.meta,
            a.created_at as "createdAt"
       from audit_log a
       left join users actor on actor.id = a.actor_id
       left join workspaces w on w.id = a.workspace_id
      ${where.length ? `where ${where.join(' and ')}` : ''}
      order by a.id desc
      limit ${param(limit)}`,
    params,
  );

  const page = result.rows.slice(0, filters.limit);
  return {
    items: page.map((row) => ({
      id: row.id,
      action: row.action,
      entity: row.entity,
      actorId: row.actorId,
      actorName: row.actorName,
      actorEmail: row.actorEmail,
      workspaceId: row.workspaceId,
      workspaceName: row.workspaceName,
      ip: row.ip,
      ua: row.ua,
      meta: sanitizeAuditMeta(row.meta),
      createdAt: row.createdAt,
    })),
    nextCursor: result.rows.length > filters.limit ? page[page.length - 1]?.id ?? null : null,
  };
}
