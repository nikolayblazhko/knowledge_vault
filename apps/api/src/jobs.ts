import { query } from './db.js';

export type JobKind = 'push';

export type Job = {
  id: string;
  kind: JobKind;
  vaultId: string;
  attempts: number;
};

export async function enqueuePush(vaultId: string): Promise<void> {
  await query(
    `insert into jobs (kind, vault_id) values ('push', $1)
     on conflict do nothing`,
    [vaultId],
  );
}

export async function claimJob(): Promise<Job | null> {
  const result = await query<{
    id: string;
    kind: JobKind;
    vaultId: string;
    attempts: number;
  }>(
    `update jobs
        set status = 'running', locked_at = now(), attempts = attempts + 1
      where id = (
        select id from jobs
         where status = 'queued' and run_at <= now()
         order by created_at
         limit 1
         for update skip locked
      )
      returning id, kind, vault_id as "vaultId", attempts`,
  );
  return result.rows[0] ?? null;
}

export async function finishJob(id: string): Promise<void> {
  await query(`update jobs set status = 'done', finished_at = now() where id = $1`, [id]);
}

export async function failJob(job: Job, message: string): Promise<void> {
  const error = message.slice(0, 1000);
  if (job.attempts >= 5) {
    await query(
      `update jobs set status = 'failed', last_error = $2, finished_at = now() where id = $1`,
      [job.id, error],
    );
    return;
  }

  const delaySeconds = Math.min(60, 2 ** job.attempts);
  await query(
    `update jobs
        set status = 'queued',
            locked_at = null,
            last_error = $2,
            run_at = now() + make_interval(secs => $3)
      where id = $1`,
    [job.id, error, delaySeconds],
  );
}

export async function recoverStaleJobs(): Promise<void> {
  await query(
    `update jobs
        set status = 'queued', locked_at = null
      where status = 'running' and locked_at < now() - interval '10 minutes'`,
  );
}
