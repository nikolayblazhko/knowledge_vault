import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { env } from './env.js';
import { HttpError } from './http.js';

const exec = promisify(execFile);

export type SshIdentity = {
  privateKey: string;
  publicKey: string;
  fingerprint: string;
};

export type SshKeyHandle = {
  path: string;
  cleanup: () => Promise<void>;
};

export async function generateSshIdentity(vaultId: string): Promise<SshIdentity> {
  await fs.mkdir(env.dataDir, { recursive: true });
  const dir = await fs.mkdtemp(path.join(env.dataDir, 'ssh-gen-'));
  const keyPath = path.join(dir, 'id_ed25519');

  try {
    await exec('ssh-keygen', [
      '-q',
      '-t',
      'ed25519',
      '-N',
      '',
      '-C',
      `vault:${vaultId}`,
      '-f',
      keyPath,
    ]);
    const [privateKey, publicKey, fingerprintOutput] = await Promise.all([
      fs.readFile(keyPath, 'utf8'),
      fs.readFile(`${keyPath}.pub`, 'utf8'),
      exec('ssh-keygen', ['-lf', `${keyPath}.pub`]).then((result) => result.stdout),
    ]);

    return {
      privateKey,
      publicKey: publicKey.trim(),
      fingerprint: fingerprintOutput.trim().split(/\s+/)[1] ?? '',
    };
  } catch (error) {
    throw new HttpError(
      500,
      'Не удалось сгенерировать SSH-ключ. Проверьте, что в окружении установлен openssh-client.',
      'ssh_keygen_failed',
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function materializeSshKey(
  vaultId: string,
  privateKey: string,
): Promise<SshKeyHandle> {
  const dir = path.join(env.dataDir, 'tmp');
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `ssh-${vaultId}-${crypto.randomBytes(6).toString('hex')}`);
  await fs.writeFile(file, privateKey.endsWith('\n') ? privateKey : `${privateKey}\n`, {
    mode: 0o600,
  });

  return {
    path: file,
    cleanup: async () => {
      await fs.rm(file, { force: true }).catch(() => undefined);
    },
  };
}

export function keysPageUrl(provider: string, host: string | null): string {
  switch (provider) {
    case 'github':
      return 'https://github.com/settings/keys';
    case 'gitlab':
      return `https://${host ?? 'gitlab.com'}/-/profile/keys`;
    case 'gitea':
      return `https://${host ?? 'localhost'}/user/settings/keys`;
    default:
      return host ? `https://${host}` : '';
  }
}

export function sshInstructions(provider: string, host: string | null): string {
  switch (provider) {
    case 'github':
      return 'Откройте Settings → SSH and GPG keys → New SSH key, вставьте ключ и сохраните.';
    case 'gitlab':
      return 'Откройте Preferences → SSH Keys, вставьте ключ и сохраните.';
    case 'gitea':
      return 'Откройте Settings → SSH / GPG Keys → Добавить ключ.';
    default:
      return `Добавьте этот ключ в настройках SSH на ${host ?? 'сервере'}, затем проверьте доступ.`;
  }
}
