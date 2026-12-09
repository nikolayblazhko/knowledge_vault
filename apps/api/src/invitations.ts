import { query } from './db.js';

/** Used and expired invitations are removed hourly; nobody needs them after that. */
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

export type InvitationRole = 'admin' | 'editor' | 'viewer';

export type PendingInvitation = {
  id: string;
  role: InvitationRole;
  email: string | null;
  createdAt: string;
  expiresAt: string;
  createdByName: string | null;
};

let timer: NodeJS.Timeout | null = null;
let cleaning = false;

/** Invitations that can still be accepted, newest first. */
export async function listPendingInvitations(
  workspaceId: string,
): Promise<PendingInvitation[]> {
  const result = await query<PendingInvitation>(
    `select i.id::text as id,
            i.role,
            i.email,
            i.created_at as "createdAt",
            i.expires_at as "expiresAt",
            u.name as "createdByName"
       from workspace_invitations i
       left join users u on u.id = i.created_by
      where i.workspace_id = $1
        and i.accepted_at is null
        and i.expires_at > now()
      order by i.created_at desc`,
    [workspaceId],
  );
  return result.rows;
}

/** Deletes one invitation of the workspace; returns false when nothing matched. */
export async function revokeInvitation(workspaceId: string, id: string): Promise<boolean> {
  const result = await query(
    'delete from workspace_invitations where workspace_id = $1 and id = $2',
    [workspaceId, id],
  );
  return (result.rowCount ?? 0) > 0;
}

/** Drops used and expired invitations; returns the number of removed rows. */
export async function purgeInvitations(): Promise<number> {
  const result = await query(
    'delete from workspace_invitations where accepted_at is not null or expires_at <= now()',
  );
  return result.rowCount ?? 0;
}

async function cleanupTick(): Promise<void> {
  if (cleaning) return;
  cleaning = true;
  try {
    const removed = await purgeInvitations();
    if (removed > 0) console.info(`[invitations] purged ${removed} stale invitations`);
  } catch (error) {
    console.error('[invitations] cleanup failed', error);
  } finally {
    cleaning = false;
  }
}

export function startInvitationCleanup(): void {
  if (timer) return;
  timer = setInterval(() => void cleanupTick(), CLEANUP_INTERVAL_MS);
  timer.unref?.();
  void cleanupTick();
}

export function stopInvitationCleanup(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
