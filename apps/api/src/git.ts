import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { env } from './env.js';
import { HttpError, type CommitInfo } from './http.js';

const exec = promisify(execFile);

const ASKPASS_SCRIPT = `#!/bin/sh
case "$1" in
  *sername*) printf '%s' "\${GIT_ASKPASS_USER:-x-access-token}" ;;
  *) printf '%s' "\${GIT_ASKPASS_TOKEN:-}" ;;
esac
`;

const SSH_WRAPPER_SCRIPT = `#!/bin/sh
exec ssh -F /dev/null -i "\${VAULT_SSH_KEY}" -o IdentitiesOnly=yes \\
  -o StrictHostKeyChecking="\${VAULT_SSH_STRICT:-accept-new}" \\
  -o UserKnownHostsFile="\${VAULT_SSH_KNOWN_HOSTS}" \\
  -o BatchMode=yes "$@"
`;

let askpassPath = '';
let sshWrapperPath = '';
let knownHostsPath = '';

export async function initGit(): Promise<void> {
  await fs.mkdir(env.reposDir, { recursive: true });
  askpassPath = path.join(env.dataDir, 'git-askpass.sh');
  await fs.writeFile(askpassPath, ASKPASS_SCRIPT, { mode: 0o700 });

  sshWrapperPath = path.join(env.dataDir, 'git-ssh.sh');
  knownHostsPath = path.join(env.dataDir, 'known_hosts');
  await fs.writeFile(sshWrapperPath, SSH_WRAPPER_SCRIPT, { mode: 0o700 });
  await fs.writeFile(knownHostsPath, '', { flag: 'a', mode: 0o600 });
}

type GitOptions = {
  cwd?: string;
  token?: string | null;
  username?: string;
  sshKeyPath?: string;
  timeoutMs?: number;
  allowFailure?: boolean;
  /** Keep the exact bytes (used when restoring a file from history). */
  trim?: boolean;
};

type GitResult = { stdout: string; stderr: string; failed: boolean };

async function runGit(args: string[], options: GitOptions = {}): Promise<GitResult> {
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: askpassPath,
    GIT_ASKPASS_TOKEN: options.token ?? '',
    GIT_ASKPASS_USER: options.username ?? 'x-access-token',
  };
  delete childEnv.GIT_SSH;

  if (options.sshKeyPath) {
    childEnv.GIT_SSH = sshWrapperPath;
    childEnv.VAULT_SSH_KEY = options.sshKeyPath;
    childEnv.VAULT_SSH_KNOWN_HOSTS = knownHostsPath;
    childEnv.VAULT_SSH_STRICT = process.env.SSH_STRICT_HOST_KEY_CHECKING ?? 'accept-new';
  }

  try {
    const { stdout, stderr } = await exec(env.gitBinary, args, {
      cwd: options.cwd,
      env: childEnv,
      maxBuffer: 64 * 1024 * 1024,
      timeout: options.timeoutMs ?? 300_000,
      windowsHide: true,
    });
    return {
      stdout: options.trim === false ? stdout : stdout.trim(),
      stderr: options.trim === false ? stderr : stderr.trim(),
      failed: false,
    };
  } catch (error) {
    const failed: GitResult = {
      stdout: '',
      stderr: humanizeGitError(error),
      failed: true,
    };
    if (options.allowFailure) return failed;
    throw new HttpError(422, failed.stderr, 'git_error');
  }
}

function humanizeGitError(error: unknown): string {
  const err = error as { stderr?: string; stdout?: string; message?: string };
  const raw = `${err.stderr ?? ''} ${err.stdout ?? ''} ${err.message ?? ''}`
    .replace(/\s+/g, ' ')
    .trim();

  if (/could not read Username|Authentication failed|terminal prompts disabled|HTTP Basic: Access denied|403 Forbidden/i.test(raw)) {
    return 'Не удалось авторизоваться. Проверьте токен и права доступа к репозиторию.';
  }
  if (/not found|does not appear to be a git repository|404/i.test(raw)) {
    return 'Репозиторий не найден. Проверьте URL и доступ.';
  }
  if (/Could not resolve host|unable to access|Network is unreachable|Connection timed out/i.test(raw)) {
    return 'Не удалось подключиться к хосту. Проверьте URL и сеть.';
  }
  if (/Permission denied \(publickey\)/i.test(raw)) {
    return 'Хост не принял SSH-ключ. Добавьте публичный ключ в настройках репозитория и нажмите «Проверить доступ» ещё раз.';
  }
  if (/Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(raw)) {
    return 'Не удалось проверить host key сервера. Проверьте отпечаток или удалите запись из known_hosts.';
  }
  if (/Connection refused|Connection timed out|Operation timed out/i.test(raw)) {
    return 'Хост не отвечает. Проверьте адрес и доступность SSH-порта.';
  }
  if (/already exists and is not an empty directory/i.test(raw)) {
    return 'Каталог репозитория уже существует.';
  }
  return raw.slice(0, 500) || 'Операция с git завершилась ошибкой.';
}

export type RepoLocation = {
  url: string;
  provider: string;
  transport: 'https' | 'ssh' | 'file';
  host: string | null;
  sshUser?: string;
  sshPort?: number;
};

function providerForHost(host: string): string {
  const value = host.toLowerCase();
  if (value.includes('github')) return 'github';
  if (value.includes('gitlab')) return 'gitlab';
  if (value.includes('gitea') || value.includes('forgejo')) return 'gitea';
  return 'git';
}

export function normalizeRepoUrl(input: string): RepoLocation {
  let value = input.trim();
  if (!value) throw new HttpError(422, 'Укажите URL репозитория', 'repo_url');

  if (/^[\w.-]+\/[\w.-]+$/.test(value)) {
    value = `https://github.com/${value}.git`;
  }
  if (value.startsWith('/')) {
    value = `file://${value}`;
  }

  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value);

  if (!hasScheme) {
    // scp-like syntax: git@github.com:owner/repo.git
    const scp = value.match(/^(?<user>[A-Za-z0-9._-]+)@(?<host>[^:/\s]+):(?<path>[^:]+)$/);
    if (scp?.groups) {
      const { user, host, path: repoPath } = scp.groups as {
        user: string;
        host: string;
        path: string;
      };
      if (!repoPath || repoPath.startsWith('//')) {
        throw new HttpError(422, 'Некорректный SSH-адрес репозитория', 'repo_url');
      }
      return {
        url: value,
        provider: providerForHost(host),
        transport: 'ssh',
        host: host.toLowerCase(),
        sshUser: user,
        sshPort: 22,
      };
    }
    value = `https://${value}`;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new HttpError(422, 'Некорректный URL репозитория', 'repo_url');
  }

  if (url.protocol === 'ssh:') {
    if (!url.hostname) {
      throw new HttpError(422, 'В SSH-ссылке не указан хост', 'repo_url');
    }
    const sshPort = url.port ? Number(url.port) : 22;
    if (!Number.isFinite(sshPort) || sshPort <= 0) {
      throw new HttpError(422, 'Некорректный порт в SSH-ссылке', 'repo_url');
    }
    const normalized = new URL(url.toString());
    normalized.hash = '';
    normalized.search = '';
    return {
      url: normalized.toString(),
      provider: providerForHost(url.hostname),
      transport: 'ssh',
      host: url.hostname.toLowerCase(),
      sshUser: url.username || 'git',
      sshPort,
    };
  }

  if (!['http:', 'https:', 'file:'].includes(url.protocol)) {
    throw new HttpError(422, 'Поддерживаются HTTPS, SSH и file-ссылки', 'repo_url');
  }

  url.username = '';
  url.password = '';
  url.hash = '';
  url.search = '';

  return {
    url: url.toString().replace(/\/+$/, ''),
    provider: url.protocol === 'file:' ? 'local' : providerForHost(url.host),
    transport: url.protocol === 'file:' ? 'file' : 'https',
    host: url.protocol === 'file:' ? null : url.host.toLowerCase(),
  };
}

export async function lsRemote(
  url: string,
  token: string | null,
  username?: string,
  sshKeyPath?: string,
): Promise<{ branch: string; head: string }> {
  const result = await runGit(['ls-remote', '--symref', url, 'HEAD'], {
    token,
    username,
    sshKeyPath,
    timeoutMs: 60_000,
  });
  const branch = result.stdout.match(/^ref:\s+refs\/heads\/(\S+)\s+HEAD$/m)?.[1];
  const head = result.stdout.match(/^([0-9a-f]{7,40})\s+HEAD$/m)?.[1];
  return { branch: branch ?? 'main', head: head ?? '' };
}

export async function cloneRepo(
  url: string,
  destination: string,
  token: string | null,
  username?: string,
  sshKeyPath?: string,
): Promise<void> {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  try {
    await runGit(['clone', '--quiet', '--origin', 'origin', url, destination], {
      token,
      username,
      sshKeyPath,
      timeoutMs: 15 * 60_000,
    });
  } catch (error) {
    await fs.rm(destination, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

export async function currentBranch(dir: string): Promise<string> {
  const result = await runGit(['symbolic-ref', '--short', 'HEAD'], {
    cwd: dir,
    allowFailure: true,
  });
  return result.stdout || 'main';
}

export async function createLocalRepo(dir: string, name: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  await runGit(['init', '--quiet', '-b', 'main'], { cwd: dir });

  await fs.writeFile(
    path.join(dir, 'README.md'),
    `# ${name}\n\nБаза знаний в git. Файлы в этом репозитории — источник правды.\n`,
    'utf8',
  );
  await fs.writeFile(
    path.join(dir, 'Добро пожаловать.md'),
    `# Добро пожаловать\n\nЭтот vault хранится в git: каждое сохранение — коммит.\n\n` +
      `- откройте любую заметку и нажмите **Редактировать**\n` +
      `- история версий лежит в панели справа\n` +
      `- ссылки вида [[README]] связывают заметки\n\n` +
      `#начало\n`,
    'utf8',
  );

  await runGit(['add', '-A'], { cwd: dir });
  await commitAll(dir, {
    message: `init: ${name}`,
    author: { name: 'Vault', email: 'vault@local' },
  });
}

export async function commitAll(
  dir: string,
  options: {
    message: string;
    author: { name: string; email: string };
    trailers?: string[];
  },
): Promise<{ sha: string; short: string; empty: boolean }> {
  await runGit(['add', '-A'], { cwd: dir });
  const status = await runGit(['status', '--porcelain'], { cwd: dir });
  if (!status.stdout) {
    const sha = await runGit(['rev-parse', 'HEAD'], { cwd: dir, allowFailure: true });
    return { sha: sha.stdout, short: sha.stdout.slice(0, 7), empty: true };
  }

  const args = [
    '-c',
    `user.name=${options.author.name}`,
    '-c',
    `user.email=${options.author.email}`,
    'commit',
    '--quiet',
    '-m',
    options.message,
  ];
  for (const trailer of options.trailers ?? []) {
    args.push('--trailer', trailer);
  }
  await runGit(args, { cwd: dir });

  const sha = (await runGit(['rev-parse', 'HEAD'], { cwd: dir })).stdout;
  return { sha, short: sha.slice(0, 7), empty: false };
}

export async function pushRepo(
  dir: string,
  token: string | null,
  username?: string,
  sshKeyPath?: string,
): Promise<{ ok: boolean; error?: string }> {
  const result = await runGit(['push', '--quiet', 'origin', 'HEAD'], {
    cwd: dir,
    token,
    username,
    sshKeyPath,
    timeoutMs: env.gitPushTimeoutMs,
    allowFailure: true,
  });
  return result.failed ? { ok: false, error: result.stderr } : { ok: true };
}

export async function commitsAheadOfRemote(dir: string): Promise<number> {
  const result = await runGit(['rev-list', '--count', '@{u}..HEAD'], {
    cwd: dir,
    allowFailure: true,
  });
  if (result.failed) return 0;
  const count = Number.parseInt(result.stdout, 10);
  return Number.isFinite(count) ? count : 0;
}

export async function pullRepo(
  dir: string,
  token: string | null,
  username?: string,
  sshKeyPath?: string,
): Promise<{ ok: boolean; conflict: boolean; message?: string }> {
  const result = await runGit(['pull', '--rebase', '--autostash', '--no-edit'], {
    cwd: dir,
    token,
    username,
    sshKeyPath,
    timeoutMs: 180_000,
    allowFailure: true,
  });
  if (!result.failed) return { ok: true, conflict: false };

  const conflict = /CONFLICT|could not apply|rebase/i.test(result.stderr);
  await runGit(['rebase', '--abort'], { cwd: dir, allowFailure: true });
  return { ok: false, conflict, message: result.stderr };
}

export async function logRepo(
  dir: string,
  limit = 50,
  filePath?: string,
): Promise<CommitInfo[]> {
  const args = [
    'log',
    `-n${Math.max(1, Math.min(200, limit))}`,
    '--pretty=format:%H%x1f%h%x1f%an%x1f%ae%x1f%at%x1f%s%x1e',
  ];
  if (filePath) {
    args.push('--follow', '--', filePath);
  }
  const result = await runGit(args, { cwd: dir, allowFailure: true });
  if (result.failed || !result.stdout) return [];

  return result.stdout
    .split('\x1e')
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const [sha, short, author, email, at, subject] = chunk.split('\x1f');
      return {
        sha: sha ?? '',
        short: short ?? '',
        author: author ?? '',
        email: email ?? '',
        date: new Date(Number(at ?? 0) * 1000).toISOString(),
        subject: subject ?? '',
      };
    });
}


export type CommitFileChange = {
  status: string;
  path: string;
};

export type CommitWithFiles = CommitInfo & {
  files: CommitFileChange[];
};

export async function logRepoWithFiles(dir: string, limit = 30): Promise<CommitWithFiles[]> {
  const result = await runGit(
    [
      'log',
      `-n${Math.max(1, Math.min(100, limit))}`,
      '--name-status',
      '--no-renames',
      '--pretty=format:%x1e%H%x1f%h%x1f%an%x1f%ae%x1f%at%x1f%s',
    ],
    { cwd: dir, allowFailure: true },
  );
  if (result.failed || !result.stdout) return [];

  return result.stdout
    .split('\x1e')
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const lines = chunk.split('\n');
      const [sha, short, author, email, at, subject] = (lines[0] ?? '').split('\x1f');
      const files: CommitFileChange[] = [];
      for (const line of lines.slice(1)) {
        const match = /^([A-Z?])\t(.+)$/.exec(line.trim());
        if (match) files.push({ status: match[1], path: match[2] });
      }
      return {
        sha: sha ?? '',
        short: short ?? '',
        author: author ?? '',
        email: email ?? '',
        date: new Date(Number(at ?? 0) * 1000).toISOString(),
        subject: subject ?? '',
        files,
      };
    });
}

export type RepoStatus = {
  branch: string;
  ahead: number;
  behind: number;
  dirty: boolean;
  hasRemote: boolean;
};

export async function statusRepo(dir: string): Promise<RepoStatus> {
  const result = await runGit(['status', '--porcelain=v2', '--branch'], {
    cwd: dir,
    allowFailure: true,
  });
  const lines = result.stdout.split('\n').filter(Boolean);
  const branchLine = lines.find((line) => line.startsWith('# branch.head '));
  const abLine = lines.find((line) => line.startsWith('# branch.ab '));
  const ahead = Number(abLine?.match(/\+(\d+)/)?.[1] ?? 0);
  const behind = Number(abLine?.match(/-(\d+)/)?.[1] ?? 0);
  const dirty = lines.some((line) => !line.startsWith('#'));
  const remote = await runGit(['remote'], { cwd: dir, allowFailure: true });

  return {
    branch: branchLine?.replace('# branch.head ', '') ?? 'main',
    ahead,
    behind,
    dirty,
    hasRemote: Boolean(remote.stdout),
  };
}

export async function commitInfo(dir: string, sha: string): Promise<CommitInfo | null> {
  const result = await runGit(
    ['show', '-s', '--pretty=format:%H%x1f%h%x1f%an%x1f%ae%x1f%at%x1f%s', sha],
    { cwd: dir, allowFailure: true },
  );
  if (result.failed || !result.stdout) return null;

  const [full, short, author, email, at, subject] = result.stdout.split('\x1f');
  return {
    sha: full ?? '',
    short: short ?? '',
    author: author ?? '',
    email: email ?? '',
    date: new Date(Number(at ?? 0) * 1000).toISOString(),
    subject: subject ?? '',
  };
}

export async function diffCommit(
  dir: string,
  sha: string,
  filePath?: string,
): Promise<string> {
  const args = ['show', '--format=', '--no-color', '--unified=3', sha];
  if (filePath) args.push('--', filePath);
  const result = await runGit(args, { cwd: dir, allowFailure: true });
  return result.failed ? '' : result.stdout;
}

export async function fileAtCommit(
  dir: string,
  sha: string,
  filePath: string,
): Promise<string | null> {
  const result = await runGit(['show', `${sha}:${filePath}`], {
    cwd: dir,
    allowFailure: true,
    trim: false,
  });
  return result.failed ? null : result.stdout;
}
