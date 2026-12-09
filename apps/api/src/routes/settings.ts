import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError, parseInput } from '../http.js';
import {
  SESSION_COOKIE,
  logAudit,
  requireUser,
  requireVaultAccess,
} from '../auth.js';
import { hashPassword, sha256, verifyPassword } from '../crypto.js';
import { one, query } from '../db.js';
import { assertPasswordLength, loadInstanceSettings } from '../instanceSettings.js';
import { vaultDir } from '../storage.js';
import fs from 'node:fs/promises';

export type UserSettings = {
  appearance: {
    accent: 'teal' | 'blue' | 'violet' | 'amber';
    density: 'comfort' | 'compact';
    editorFont: number;
    contentWidth: number;
    fontFamily: 'sans' | 'serif' | 'mono';
    lineHeight: 'compact' | 'normal' | 'relaxed';
    theme: 'dark' | 'light' | 'system';
  };
  editor: {
    defaultMode: 'reading' | 'live' | 'source';
    spellcheck: boolean;
    wikiAutocomplete: boolean;
    confirmMove: boolean;
  };
  notifications: {
    toasts: boolean;
  };
};

export const DEFAULT_SETTINGS: UserSettings = {
  appearance: {
    accent: 'teal',
    density: 'comfort',
    editorFont: 16,
    contentWidth: 820,
    fontFamily: 'sans',
    lineHeight: 'normal',
    theme: 'dark',
  },
  editor: {
    defaultMode: 'reading',
    spellcheck: true,
    wikiAutocomplete: true,
    confirmMove: true,
  },
  notifications: {
    toasts: true,
  },
};

function mergeSettings(stored: unknown, patch: unknown): UserSettings {
  const base = structuredClone(DEFAULT_SETTINGS);
  const source = (stored ?? {}) as Partial<UserSettings>;

  for (const group of ['appearance', 'editor', 'notifications'] as const) {
    Object.assign(base[group], source[group] ?? {});
  }

  if (patch) {
    const update = patch as Partial<UserSettings>;
    for (const group of ['appearance', 'editor', 'notifications'] as const) {
      Object.assign(base[group], update[group] ?? {});
    }
  }

  return base;
}

const settingsPatchSchema = z.object({
  appearance: z
    .object({
      accent: z.enum(['teal', 'blue', 'violet', 'amber']),
      density: z.enum(['comfort', 'compact']),
      editorFont: z.number().int().min(13).max(22),
      contentWidth: z.number().int().min(640).max(1100),
      fontFamily: z.enum(['sans', 'serif', 'mono']),
      lineHeight: z.enum(['compact', 'normal', 'relaxed']),
      theme: z.enum(['dark', 'light', 'system']),
    })
    .partial()
    .optional(),
  editor: z
    .object({
      defaultMode: z.enum(['reading', 'live', 'source']),
      spellcheck: z.boolean(),
      wikiAutocomplete: z.boolean(),
      confirmMove: z.boolean(),
    })
    .partial()
    .optional(),
  notifications: z
    .object({
      toasts: z.boolean(),
    })
    .partial()
    .optional(),
});

const profileSchema = z.object({
  name: z.string().trim().min(1, 'Укажите имя').max(120),
});

const passwordSchema = z.object({
  current: z.string().min(1, 'Введите текущий пароль').max(200),
  next: z.string().max(200),
});

const vaultSettingsSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  settings: z
    .object({
      notesOnlyDefault: z.boolean(),
    })
    .partial()
    .optional(),
});

type VaultSettings = {
  notesOnlyDefault: boolean;
};

const DEFAULT_VAULT_SETTINGS: VaultSettings = {
  notesOnlyDefault: false,
};

function mergeVaultSettings(stored: unknown, patch: unknown): VaultSettings {
  const base = { ...DEFAULT_VAULT_SETTINGS, ...((stored ?? {}) as Partial<VaultSettings>) };
  return { ...base, ...((patch ?? {}) as Partial<VaultSettings>) };
}

type VaultRow = {
  id: string;
  name: string;
  repoUrl: string | null;
  provider: string;
  defaultBranch: string;
  syncState: string;
  sshPublicKey: string | null;
  sshFingerprint: string | null;
  accessMode: 'workspace' | 'restricted';
  workspaceKind: 'personal' | 'organization';
  settings: unknown;
};

export default async function settingsRoutes(app: FastifyInstance) {
  app.get('/settings', async (request) => {
    const user = await requireUser(request);
    const row = await one<{ settings: unknown }>('select settings from users where id = $1', [
      user.id,
    ]);
    return { settings: mergeSettings(row?.settings, null) };
  });

  app.patch('/settings', async (request) => {
    const user = await requireUser(request);
    const patch = parseInput(settingsPatchSchema, request.body);

    const row = await one<{ settings: unknown }>('select settings from users where id = $1', [
      user.id,
    ]);
    const settings = mergeSettings(row?.settings, patch);
    await query('update users set settings = $2::jsonb where id = $1', [
      user.id,
      JSON.stringify(settings),
    ]);

    return { settings };
  });

  app.patch('/me', async (request) => {
    const user = await requireUser(request);
    const body = parseInput(profileSchema, request.body);

    const updated = await one<{
      id: string;
      email: string;
      name: string;
      avatarUpdatedAt: string | null;
    }>(
      `update users set name = $2 where id = $1
        returning id, email, name, avatar_updated_at as "avatarUpdatedAt"`,
      [user.id, body.name],
    );

    return { user: updated };
  });

  app.post('/me/password', async (request) => {
    const user = await requireUser(request);
    const body = parseInput(passwordSchema, request.body);
    const settings = await loadInstanceSettings();
    assertPasswordLength(
      body.next,
      settings,
      `Новый пароль — минимум ${settings.security.passwordMinLength} символов`,
    );

    const row = await one<{ password_hash: string }>(
      'select password_hash from users where id = $1',
      [user.id],
    );
    if (!row || !(await verifyPassword(body.current, row.password_hash))) {
      throw new HttpError(400, 'Текущий пароль неверен', 'invalid_password');
    }

    const hash = await hashPassword(body.next);
    await query('update users set password_hash = $2 where id = $1', [user.id, hash]);

    const token = request.cookies[SESSION_COOKIE];
    const currentHash = token ? sha256(token) : '';
    const revoked = await query(
      'delete from sessions where user_id = $1 and token_hash <> $2',
      [user.id, currentHash],
    );

    await logAudit(request, user.id, 'user.password_change', 'user', {}, null);
    return { ok: true, sessionsRevoked: revoked.rowCount ?? 0 };
  });

  app.get('/vaults/:vaultId/settings', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'viewer');

    const row = await one<VaultRow>(
      `select v.id, v.name, v.repo_url as "repoUrl", v.provider,
              v.default_branch as "defaultBranch", v.sync_state as "syncState",
              v.ssh_public_key as "sshPublicKey", v.ssh_fingerprint as "sshFingerprint",
              v.access_mode as "accessMode", w.kind as "workspaceKind", v.settings
         from vaults v
         join workspaces w on w.id = v.workspace_id
        where v.id = $1`,
      [vaultId],
    );
    if (!row) throw new HttpError(404, 'Vault не найден', 'vault_not_found');

    return {
      vault: {
        id: row.id,
        name: row.name,
        repoUrl: row.repoUrl,
        provider: row.provider,
        defaultBranch: row.defaultBranch,
        syncState: row.syncState,
        sshPublicKey: row.sshPublicKey,
        sshFingerprint: row.sshFingerprint,
        accessMode: row.accessMode,
        workspaceKind: row.workspaceKind,
      },
      canManageAccess: access.role === 'owner' || access.role === 'admin',
      settings: mergeVaultSettings(row.settings, null),
    };
  });

  app.patch('/vaults/:vaultId/settings', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'admin');
    const body = parseInput(vaultSettingsSchema, request.body);

    const row = await one<{ settings: unknown; name: string }>(
      'select settings, name from vaults where id = $1',
      [vaultId],
    );
    if (!row) throw new HttpError(404, 'Vault не найден', 'vault_not_found');

    const name = body.name ?? row.name;
    const settings = mergeVaultSettings(row.settings, body.settings);

    await query('update vaults set name = $2, settings = $3::jsonb where id = $1', [
      vaultId,
      name,
      JSON.stringify(settings),
    ]);
    await logAudit(
      request,
      user.id,
      'vault.settings',
      'vault',
      { name, settings },
      access.workspaceId,
    );

    return { name, settings };
  });

  app.delete('/vaults/:vaultId/remote', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'admin');

    await query(
      `update vaults
          set repo_url = null,
              token_enc = null,
              ssh_public_key = null,
              ssh_private_enc = null,
              ssh_fingerprint = null,
              sync_state = 'ok'
        where id = $1`,
      [vaultId],
    );
    await logAudit(request, user.id, 'vault.remote_disconnect', 'vault', {}, access.workspaceId);

    return { ok: true };
  });

  app.delete('/vaults/:vaultId/all', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'admin');
    const body = parseInput(z.object({ name: z.string().trim().min(1) }), request.body);

    if (body.name !== access.name) {
      throw new HttpError(400, 'Имя vault не совпадает', 'name_mismatch');
    }

    await query('delete from vaults where id = $1', [vaultId]);
    await fs.rm(vaultDir(vaultId), { recursive: true, force: true }).catch(() => undefined);
    await logAudit(
      request,
      user.id,
      'vault.delete',
      'vault',
      { name: access.name, repoUrl: access.repoUrl },
      access.workspaceId,
    );

    return { ok: true };
  });
}
