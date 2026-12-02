import path from 'node:path';
import { env } from './env.js';

export function vaultDir(vaultId: string): string {
  return path.join(env.reposDir, vaultId);
}

export function tokenUsername(provider: string): string {
  // GitLab expects oauth2 as the basic-auth username; GitHub/Gitea accept x-access-token.
  return provider === 'gitlab' ? 'oauth2' : 'x-access-token';
}
