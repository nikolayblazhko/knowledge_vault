import type { VaultAccess } from './auth.js';
import { decryptSecret } from './crypto.js';
import { query } from './db.js';
import { commitAll, pushRepo } from './git.js';
import { materializeSshKey } from './ssh.js';
import { tokenUsername } from './storage.js';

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

  let push: PushSummary = null;
  if (options.access.repoUrl) {
    const token = decryptSecret(options.access.tokenEnc);
    const privateKey = decryptSecret(options.access.sshPrivateEnc);
    const key = privateKey ? await materializeSshKey(options.vaultId, privateKey) : null;
    try {
      push = await pushRepo(
        options.dir,
        token,
        tokenUsername(options.access.provider),
        key?.path,
      );
    } finally {
      if (key) await key.cleanup();
    }
  }

  const syncState = push && !push.ok ? 'unpushed' : 'ok';
  await query('update vaults set sync_state = $2, last_synced_at = now() where id = $1', [
    options.vaultId,
    syncState,
  ]);

  return { commit, push, syncState };
}
