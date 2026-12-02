import type { VaultAccess } from './auth.js';
import { query } from './db.js';
import { commitAll } from './git.js';
import { enqueuePush } from './jobs.js';

export type PushSummary = { ok: boolean; error?: string } | null;

type PublishOptions = {
  vaultId: string;
  dir: string;
  access: VaultAccess;
  message: string;
  author: { name: string; email: string };
  trailers?: string[];
};

export async function publishCommit(options: PublishOptions): Promise<{
  commit: { sha: string; short: string; empty: boolean };
  push: PushSummary;
  syncState: string;
}> {
  const commit = await commitAll(options.dir, {
    message: options.message,
    author: options.author,
    trailers: options.trailers,
  });

  const push: PushSummary = null;
  const syncState = options.access.repoUrl ? 'pending' : 'ok';

  if (options.access.repoUrl) {
    await enqueuePush(options.vaultId);
  }

  await query('update vaults set sync_state = $2, last_synced_at = now() where id = $1', [
    options.vaultId,
    syncState,
  ]);

  return { commit, push, syncState };
}
