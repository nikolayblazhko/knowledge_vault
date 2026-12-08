import { decryptSecret } from './crypto.js';
import { query } from './db.js';
import { commitsAheadOfRemote, pushRepo } from './git.js';
import { claimJob, enqueuePush, failJob, finishJob, recoverStaleJobs, type Job } from './jobs.js';
import { isMaintenanceActive } from './maintenance.js';
import { materializeSshKey } from './ssh.js';
import { tokenUsername, vaultDir } from './storage.js';

let ticking = false;
let timer: NodeJS.Timeout | null = null;

type VaultPushRow = {
  repoUrl: string | null;
  provider: string;
  tokenEnc: string | null;
  sshPrivateEnc: string | null;
};

async function pushVault(job: Job): Promise<void> {
  const result = await query<VaultPushRow>(
    `select repo_url as "repoUrl", provider,
            token_enc as "tokenEnc", ssh_private_enc as "sshPrivateEnc"
       from vaults where id = $1`,
    [job.vaultId],
  );
  const vault = result.rows[0];
  if (!vault?.repoUrl) return;

  const token = decryptSecret(vault.tokenEnc);
  const privateKey = decryptSecret(vault.sshPrivateEnc);
  const key = privateKey ? await materializeSshKey(job.vaultId, privateKey) : null;

  try {
    const push = await pushRepo(
      vaultDir(job.vaultId),
      token,
      tokenUsername(vault.provider),
      key?.path,
    );

    if (!push.ok) {
      await query(`update vaults set sync_state = 'unpushed' where id = $1`, [job.vaultId]);
      throw new Error(push.error ?? 'push failed');
    }

    await query(
      `update vaults set sync_state = 'ok', last_synced_at = now() where id = $1`,
      [job.vaultId],
    );
  } finally {
    if (key) await key.cleanup();
  }
}

async function processJob(job: Job): Promise<void> {
  try {
    if (job.kind === 'push') {
      await pushVault(job);
    }
    await finishJob(job.id);

    // A save can commit while the push is in flight. The unique index allows
    // only one pending push per vault, so check the remote tracking branch
    // after finishing and enqueue a follow-up if needed.
    if (job.kind === 'push' && (await commitsAheadOfRemote(vaultDir(job.vaultId))) > 0) {
      await enqueuePush(job.vaultId);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'job failed';
    await failJob(job, message).catch((retryError) => {
      console.error('[jobs] failed to reschedule job', retryError);
    });
  }
}

async function tick(): Promise<void> {
  if (ticking || isMaintenanceActive()) return;
  ticking = true;
  try {
    for (;;) {
      const job = await claimJob();
      if (!job) break;
      await processJob(job);
      if (isMaintenanceActive()) break;
    }
  } catch (error) {
    console.error('[jobs] tick failed', error);
  } finally {
    ticking = false;
  }
}

/** Gives an in-flight push a short chance to finish before an archive is made. */
export async function waitForWorkerIdle(timeoutMs = 10_000): Promise<void> {
  const startedAt = Date.now();
  while (ticking && Date.now() - startedAt < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export function startJobRunner(): void {
  if (timer) return;
  void recoverStaleJobs().catch((error) => {
    console.error('[jobs] stale recovery failed', error);
  });
  timer = setInterval(() => void tick(), 1000);
  timer.unref?.();
  void tick();
}

export function stopJobRunner(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
