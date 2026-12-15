import type {
  Commit,
  AuditEntry,
  AuditQuery,
  CreateVaultResult,
  CopyFolderResult,
  CopyNoteResult,
  Note,
  NoteLinks,
  ActivityCommit,
  AdminOverview,
  AdminUser,
  AdminWorkspace,
  InstanceInfo,
  InstanceSettings,
  InstanceSettingsPatch,
  MailSettings,
  MailSettingsInput,
  BackupInfo,
  BackupRun,
  BackupSchedule,
  BackupState,
  MaintenanceState,
  RestoreResult,
  Department,
  DepartmentMember,
  VaultAccessInfo,
  VaultAccessSummary,
  HealthReport,
  PageSummary,
  RepoStatus,
  SearchResult,
  Session,
  SshKeyInfo,
  TreeNode,
  UserSettings,
  Vault,
  VaultSettings,
  VaultSettingsInfo,
  FolderToc,
  PathPreview,
  InvitationRole,
  InvitationScope,
  PendingInvitation,
  User,
  Workspace,
  WorkspaceInvitation,
  WorkspaceMember,
} from './types';

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const payload = data as { error?: string; code?: string; details?: unknown } | null;
    throw new ApiError(
      response.status,
      payload?.error ?? `Ошибка запроса (${response.status})`,
      payload?.code,
      payload?.details,
    );
  }

  return data as T;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };
  // Only advertise a JSON body when we actually send one: Fastify rejects
  // empty bodies that claim to be application/json.
  if (init?.body !== undefined && init.body !== null) {
    headers['content-type'] = 'application/json';
  }

  const response = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    ...init,
    headers,
  });

  return parseResponse<T>(response);
}

async function requestForm<T>(
  path: string,
  body: FormData,
  method: 'POST' | 'PUT' = 'POST',
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    body,
  });
  return parseResponse<T>(response);
}

export function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Неизвестная ошибка';
}

export type AttachmentResult = {
  path: string;
  name: string;
  size: number;
  mime: string;
  commit: { sha: string; short: string; empty: boolean };
  push: { ok: boolean; error?: string } | null;
  syncState: string;
};

export type SaveResult = {
  note: Note;
  commit: { sha: string; short: string; empty: boolean };
  push: { ok: boolean; error?: string } | null;
  syncState: string;
};

export type CreateNoteResult = {
  note: Note;
  commit: { sha: string; short: string };
  push: { ok: boolean; error?: string } | null;
  syncState: string;
};

export type PublicNoteRef = {
  id: string;
  path: string;
  title: string;
  description: string;
};

export type PublicSection = {
  id: string;
  title: string;
  description: string;
  notes: PublicNoteRef[];
};

export type PublicBaseMeta = {
  slug: string;
  title: string;
  description: string;
  updatedAt: string;
  workspaceName: string;
  vaultName: string;
  notesCount: number;
  sectionsCount: number;
  homePath: string;
};

export type PublicContents = {
  base: PublicBaseMeta;
  sections: PublicSection[];
  home: PublicNote | null;
};

export type PublicSearchHit = {
  path: string;
  title: string;
  snippet: string;
  section: string | null;
};

export type PublicSearch = {
  results: PublicSearchHit[];
  query: string;
};

export type PublicSiteStatus = {
  site: {
    slug: string;
    title: string;
    enabled: boolean;
    urlPath: string;
    homePath: string;
    newNotesMode: 'closed' | 'folder';
    folderPaths: string[];
  } | null;
  publishedPaths: string[];
  stats: { total: number; published: number };
};

export type PublicNote = {
  id: string;
  path: string;
  title: string;
  body: string;
  updatedAt: string;
};

export type PublicNotePage = {
  base: PublicBaseMeta;
  sections: PublicSection[];
  section: PublicSection;
  note: PublicNote;
  prev: PublicNoteRef | null;
  next: PublicNoteRef | null;
};

export type PublicOwner = {
  base: {
    slug: string;
    enabled: boolean;
    title: string;
    description: string;
    homePath: string | null;
    newNotesMode: 'closed' | 'folder';
    folderPaths: string[];
    publishedAt: string | null;
    updatedAt: string;
    notesCount: number;
    totalNotesCount: number;
    sectionsCount: number;
    urlPath: string;
  };
};

export type PublicBaseSettings = {
  title: string;
  description: string;
  slug?: string;
  homePath?: string | null;
  newNotesMode?: 'closed' | 'folder';
  folderPaths?: string[];
};

export const api = {
  instance: () => request<InstanceInfo>('/instance'),

  me: () => request<Session>('/me'),

  createWorkspace: (name: string) =>
    request<{ workspace: Workspace; workspaces: Workspace[] }>('/workspaces', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  adminOverview: () => request<AdminOverview>('/admin/overview'),

  adminWorkspaces: () =>
    request<{ workspaces: AdminWorkspace[] }>('/admin/workspaces'),

  adminUsers: () => request<{ users: AdminUser[] }>('/admin/users'),

  adminCreateUser: (input: {
    name: string;
    email: string;
    password: string;
    isSystemAdmin?: boolean;
  }) =>
    request<{ user: Omit<AdminUser, 'createdAt' | 'workspaces'> }>('/admin/users', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  adminAudit: (filters: AuditQuery = {}) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== '') search.set(key, String(value));
    }
    const suffix = search.toString();
    return request<{ items: AuditEntry[]; nextCursor: string | null }>(
      `/admin/audit${suffix ? `?${suffix}` : ''}`,
    );
  },

  setSystemAdmin: (userId: string, enabled: boolean) =>
    request<{ ok: true }>(`/admin/users/${userId}/system-admin`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),

  adminDeleteWorkspace: (workspaceId: string) =>
    request<{ ok: true }>(`/admin/workspaces/${workspaceId}`, { method: 'DELETE' }),

  adminMail: () => request<{ settings: MailSettings }>('/admin/mail'),

  adminSettings: () => request<{ settings: InstanceSettings }>('/admin/settings'),

  saveAdminSettings: (patch: InstanceSettingsPatch) =>
    request<{ settings: InstanceSettings }>('/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  revokeOtherSessions: () =>
    request<{ ok: true; sessionsRevoked: number }>('/admin/sessions/revoke-others', {
      method: 'POST',
    }),

  saveAdminMail: (input: MailSettingsInput) =>
    request<{ settings: MailSettings }>('/admin/mail', {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  testAdminMail: (to?: string) =>
    request<{ ok: true; to: string }>('/admin/mail/test', {
      method: 'POST',
      body: JSON.stringify(to ? { to } : {}),
    }),

  adminBackups: () => request<BackupState>('/admin/backup'),

  saveAdminBackupSchedule: (input: BackupSchedule) =>
    request<{ schedule: BackupSchedule; lastRun: BackupRun | null; nextRunAt: string | null }>(
      '/admin/backup/schedule',
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
    ),

  createAdminBackup: () =>
    request<{ backup: BackupInfo; removed: string[] }>('/admin/backup', { method: 'POST' }),

  deleteAdminBackup: (name: string) =>
    request<{ ok: true }>(`/admin/backup/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    }),

  restoreAdminBackup: (archive: File, confirmation: string) => {
    const form = new FormData();
    form.append('confirmation', confirmation);
    form.append('archive', archive, archive.name);
    return requestForm<RestoreResult>('/admin/backup/restore', form);
  },

  deleteWorkspace: (workspaceId: string) =>
    request<{ workspaces: Workspace[] }>(`/workspaces/${workspaceId}`, {
      method: 'DELETE',
    }),

  workspaceVaultAccess: (workspaceId: string) =>
    request<{ vaults: VaultAccessSummary[] }>(`/workspaces/${workspaceId}/vault-access`),

  vaultAccess: (vaultId: string) =>
    request<VaultAccessInfo>(`/vaults/${vaultId}/access`),

  saveVaultAccess: (
    vaultId: string,
    payload: {
      accessMode: 'workspace' | 'restricted';
      departmentId: string | null;
      members: Array<{ userId: string; role: 'admin' | 'editor' | 'commenter' | 'viewer' }>;
    },
  ) =>
    request<{ ok: true }>(`/vaults/${vaultId}/access`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  workspaceDepartments: (workspaceId: string) =>
    request<{ departments: Department[] }>(`/workspaces/${workspaceId}/departments`),

  createDepartment: (workspaceId: string, name: string, description = '') =>
    request<{ department: Department }>(`/workspaces/${workspaceId}/departments`, {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    }),

  updateDepartment: (departmentId: string, name: string, description = '') =>
    request<{ department: Department }>(`/departments/${departmentId}`, {
      method: 'PATCH',
      body: JSON.stringify({ name, description }),
    }),

  deleteDepartment: (departmentId: string) =>
    request<{ ok: true }>(`/departments/${departmentId}`, { method: 'DELETE' }),

  departmentMembers: (departmentId: string) =>
    request<{ members: DepartmentMember[] }>(`/departments/${departmentId}/members`),

  addDepartmentMember: (
    departmentId: string,
    userId: string,
    role: 'head' | 'editor' | 'viewer',
  ) =>
    request<{ ok: true }>(`/departments/${departmentId}/members`, {
      method: 'POST',
      body: JSON.stringify({ userId, role }),
    }),

  updateDepartmentMember: (
    departmentId: string,
    userId: string,
    role: 'head' | 'editor' | 'viewer',
  ) =>
    request<{ ok: true }>(`/departments/${departmentId}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),

  removeDepartmentMember: (departmentId: string, userId: string) =>
    request<{ ok: true }>(`/departments/${departmentId}/members/${userId}`, {
      method: 'DELETE',
    }),

  folderToc: (vaultId: string, path: string) =>
    request<{ folderToc: FolderToc }>(
      `/vaults/${vaultId}/folder-toc?path=${encodeURIComponent(path)}`,
    ),

  saveFolderToc: (
    vaultId: string,
    payload: {
      path: string;
      title?: string;
      description?: string;
      sort?: 'manual' | 'name' | 'updated';
      includeSubfolders?: boolean;
      showDescriptions?: boolean;
      order?: string[];
      hidden?: string[];
    },
  ) =>
    request<{ folderToc: FolderToc }>(`/vaults/${vaultId}/folder-toc`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  workspaceMembers: (workspaceId: string) =>
    request<{ members: WorkspaceMember[] }>(`/workspaces/${workspaceId}/members`),

  inviteToWorkspace: (
    workspaceId: string,
    role: InvitationRole,
    email?: string,
    scope?: { departmentId?: string; vaultId?: string },
  ) =>
    request<WorkspaceInvitation>(`/workspaces/${workspaceId}/invitations`, {
      method: 'POST',
      body: JSON.stringify({
        role,
        ...(email ? { email } : {}),
        ...(scope?.departmentId ? { departmentId: scope.departmentId } : {}),
        ...(scope?.vaultId ? { vaultId: scope.vaultId } : {}),
      }),
    }),

  workspaceInvitations: (
    workspaceId: string,
    scope?: { departmentId?: string; vaultId?: string },
  ) => {
    const params = new URLSearchParams();
    if (scope?.departmentId) params.set('departmentId', scope.departmentId);
    if (scope?.vaultId) params.set('vaultId', scope.vaultId);
    const query = params.toString();
    return request<{ invitations: PendingInvitation[] }>(
      `/workspaces/${workspaceId}/invitations${query ? `?${query}` : ''}`,
    );
  },

  revokeWorkspaceInvitation: (workspaceId: string, invitationId: string) =>
    request<{ ok: true }>(
      `/workspaces/${workspaceId}/invitations/${invitationId}`,
      { method: 'DELETE' },
    ),

  resendWorkspaceInvitation: (workspaceId: string, invitationId: string) =>
    request<WorkspaceInvitation>(
      `/workspaces/${workspaceId}/invitations/${invitationId}/resend`,
      { method: 'POST' },
    ),

  acceptInvitation: (token: string) =>
    request<{ workspace: Workspace | null; scope: InvitationScope | null; workspaces: Workspace[] }>(
      `/invitations/${encodeURIComponent(token)}/accept`,
      { method: 'POST' },
    ),

  updateWorkspaceMember: (workspaceId: string, userId: string, role: 'admin' | 'editor' | 'viewer') =>
    request<{ ok: true }>(`/workspaces/${workspaceId}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),

  removeWorkspaceMember: (workspaceId: string, userId: string) =>
    request<{ ok: true }>(`/workspaces/${workspaceId}/members/${userId}`, {
      method: 'DELETE',
    }),

  login: (email: string, password: string) =>
    request<Session>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (name: string, email: string, password: string) =>
    request<Session>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    }),

  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST', body: '{}' }),

  vaults: (workspaceId?: string) =>
    request<{ vaults: Vault[] }>(
      workspaceId ? `/vaults?workspaceId=${encodeURIComponent(workspaceId)}` : '/vaults',
    ),

  vault: (vaultId: string) =>
    request<{ vault: Vault; status: RepoStatus | null; commits: Commit[] }>(
      `/vaults/${vaultId}`,
    ),

  copyFolder: (
    sourceVaultId: string,
    payload: {
      path: string;
      targetVaultId: string;
      targetPath?: string;
    },
  ) =>
    request<CopyFolderResult>(`/vaults/${sourceVaultId}/folder/copy`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  copyNote: (
    sourceVaultId: string,
    payload: {
      path: string;
      targetVaultId: string;
      targetPath?: string;
    },
  ) =>
    request<CopyNoteResult>(`/vaults/${sourceVaultId}/note/copy`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createVault: (payload: {
    repoUrl?: string;
    token?: string;
    name?: string;
    create?: boolean;
    workspaceId?: string;
  }) =>
    request<CreateVaultResult>('/vaults', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  connectVault: (vaultId: string) =>
    request<{ vault: Vault; notes: number; files: number }>(
      `/vaults/${vaultId}/connect`,
      { method: 'POST', body: '{}' },
    ),

  deleteVault: (vaultId: string) =>
    request<{ ok: boolean }>(`/vaults/${vaultId}`, { method: 'DELETE' }),

  sshKey: (vaultId: string) =>
    request<{ ssh: SshKeyInfo }>(`/vaults/${vaultId}/ssh-key`),

  sync: (vaultId: string) =>
    request<{
      notes: number;
      files: number;
      vault: Vault;
      pull: { ok: boolean; conflict: boolean; message?: string } | null;
    }>(`/vaults/${vaultId}/sync`, { method: 'POST', body: '{}' }),

  tree: (vaultId: string) => request<{ tree: TreeNode[] }>(`/vaults/${vaultId}/tree`),

  note: (vaultId: string, path: string) =>
    request<{ note: Note }>(`/vaults/${vaultId}/note?path=${encodeURIComponent(path)}`),

  saveNote: (vaultId: string, path: string, body: string, etag?: string) =>
    request<SaveResult>(`/vaults/${vaultId}/note`, {
      method: 'PUT',
      body: JSON.stringify({ path, body, etag }),
    }),

  createNote: (vaultId: string, title: string, dir?: string, body?: string) =>
    request<CreateNoteResult>(`/vaults/${vaultId}/note`, {
      method: 'POST',
      body: JSON.stringify({ title, ...(dir ? { dir } : {}), ...(body ? { body } : {}) }),
    }),

  publishNote: (vaultId: string, path: string, published: boolean) =>
    request<SaveResult>(`/vaults/${vaultId}/note/publish`, {
      method: 'POST',
      body: JSON.stringify({ path, published }),
    }),

  siteStatus: (vaultId: string) => request<PublicSiteStatus>(`/vaults/${vaultId}/site`),

  pages: (vaultId: string) =>
    request<{ pages: PageSummary[] }>(`/vaults/${vaultId}/pages`),

  health: (vaultId: string) =>
    request<HealthReport>(`/vaults/${vaultId}/health`),

  activity: (vaultId: string, limit = 30) =>
    request<{ commits: ActivityCommit[] }>(`/vaults/${vaultId}/activity?limit=${limit}`),

  createFolder: (vaultId: string, path: string) =>
    request<{ path: string; commit: Commit; syncState: string }>(
      `/vaults/${vaultId}/folder`,
      { method: 'POST', body: JSON.stringify({ path }) },
    ),

  movePath: (vaultId: string, from: string, to: string) =>
    request<{
      from: string;
      to: string;
      type: 'file' | 'dir';
      moved: number;
      linksUpdated: number;
      commit: Commit;
      syncState: string;
    }>(`/vaults/${vaultId}/path`, {
      method: 'PATCH',
      body: JSON.stringify({ from, to }),
    }),

  previewMovePath: (vaultId: string, from: string, to: string) =>
    request<PathPreview>(`/vaults/${vaultId}/path/preview`, {
      method: 'POST',
      body: JSON.stringify({ from, to }),
    }),

  deletePath: (vaultId: string, path: string) =>
    request<{
      path: string;
      type: 'file' | 'dir';
      files: number;
      commit: Commit;
      syncState: string;
    }>(`/vaults/${vaultId}/path?path=${encodeURIComponent(path)}`, {
      method: 'DELETE',
    }),

  commits: (vaultId: string, limit = 50) =>
    request<{ commits: Commit[] }>(`/vaults/${vaultId}/commits?limit=${limit}`),

  commitDiff: (vaultId: string, sha: string, path?: string) =>
    request<{ commit: Commit; patch: string }>(
      `/vaults/${vaultId}/commits/${sha}${path ? `?path=${encodeURIComponent(path)}` : ''}`,
    ),

  noteLinks: (vaultId: string, path: string) =>
    request<NoteLinks>(`/vaults/${vaultId}/note/links?path=${encodeURIComponent(path)}`),

  noteHistory: (vaultId: string, path: string) =>
    request<{ commits: Commit[] }>(
      `/vaults/${vaultId}/note/history?path=${encodeURIComponent(path)}`,
    ),

  restoreNote: (vaultId: string, path: string, sha: string) =>
    request<SaveResult>(`/vaults/${vaultId}/note/restore`, {
      method: 'POST',
      body: JSON.stringify({ path, sha }),
    }),

  uploadAttachment: async (vaultId: string, file: File): Promise<AttachmentResult> => {
    const form = new FormData();
    form.append('file', file);
    const response = await fetch(`/api/vaults/${vaultId}/attachment`, {
      method: 'POST',
      credentials: 'same-origin',
      body: form,
    });
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    if (!response.ok) {
      throw new ApiError(
        response.status,
        (data as { error?: string } | null)?.error ?? 'Не удалось загрузить файл',
        (data as { code?: string } | null)?.code,
      );
    }
    return data as AttachmentResult;
  },

  settings: () => request<{ settings: UserSettings }>('/settings'),

  saveSettings: (patch: {
    appearance?: Partial<UserSettings['appearance']>;
    editor?: Partial<UserSettings['editor']>;
    notifications?: Partial<UserSettings['notifications']>;
  }) =>
    request<{ settings: UserSettings }>('/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  updateProfile: (name: string) =>
    request<{
      user: { id: string; email: string; name: string; avatarUpdatedAt: string | null };
    }>('/me', {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),

  uploadAvatar: (file: Blob) => {
    const form = new FormData();
    form.append('file', file, file instanceof File ? file.name : 'avatar.jpg');
    return requestForm<{ user: User }>('/me/avatar', form, 'PUT');
  },

  deleteAvatar: () => request<{ user: User }>('/me/avatar', { method: 'DELETE' }),

  changePassword: (current: string, next: string) =>
    request<{ ok: boolean; sessionsRevoked: number }>('/me/password', {
      method: 'POST',
      body: JSON.stringify({ current, next }),
    }),

  vaultSettings: (vaultId: string) =>
    request<VaultSettingsInfo>(`/vaults/${vaultId}/settings`),

  saveVaultSettings: (
    vaultId: string,
    body: { name?: string; settings?: Partial<VaultSettings> },
  ) =>
    request<{ name: string; settings: VaultSettings }>(`/vaults/${vaultId}/settings`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  disconnectRemote: (vaultId: string) =>
    request<{ ok: boolean }>(`/vaults/${vaultId}/remote`, { method: 'DELETE' }),

  deleteVaultAll: (vaultId: string, name: string) =>
    request<{ ok: boolean }>(`/vaults/${vaultId}/all`, {
      method: 'DELETE',
      body: JSON.stringify({ name }),
    }),

  version: () =>
    request<{ version: string; commit: string; node: string }>('/version'),

  search: (vaultId: string, query: string, folder = '') =>
    request<{ results: SearchResult[]; query: string; folder: string }>(
      `/vaults/${vaultId}/search?q=${encodeURIComponent(query)}${
        folder ? `&folder=${encodeURIComponent(folder)}` : ''
      }`,
    ),

  searchWorkspace: (workspaceId: string, query: string) =>
    request<{ results: SearchResult[]; query: string }>(
      `/workspaces/${workspaceId}/search?q=${encodeURIComponent(query)}`,
    ),

  publicContents: (slug: string) => request<PublicContents>(`/public/${encodeURIComponent(slug)}`),

  publicNote: (slug: string, path: string) =>
    request<PublicNotePage>(
      `/public/${encodeURIComponent(slug)}/note?path=${encodeURIComponent(path)}`,
    ),

  publicRawUrl: (slug: string, path: string) =>
    `/api/public/${encodeURIComponent(slug)}/raw?path=${encodeURIComponent(path)}`,

  publicSearch: (slug: string, query: string) =>
    request<PublicSearch>(
      `/public/${encodeURIComponent(slug)}/search?q=${encodeURIComponent(query)}`,
    ),

  vaultPublic: (vaultId: string) => request<PublicOwner>(`/vaults/${vaultId}/public`),

  savePublicBase: (
    vaultId: string,
    settings: PublicBaseSettings,
  ) =>
    request<PublicOwner>(`/vaults/${vaultId}/public`, {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  publishPublic: (vaultId: string) =>
    request<PublicOwner>(`/vaults/${vaultId}/public/publish`, { method: 'POST' }),

  unpublishPublic: (vaultId: string) =>
    request<PublicOwner>(`/vaults/${vaultId}/public/unpublish`, { method: 'POST' }),
};
