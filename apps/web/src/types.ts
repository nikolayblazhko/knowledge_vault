export type User = {
  id: string;
  email: string;
  name: string;
  isSystemAdmin: boolean;
  avatarUpdatedAt: string | null;
};

export type Workspace = {
  id: string;
  name: string;
  slug: string;
  role: string;
  kind: 'personal' | 'organization';
  vaultsCount?: number;
  pendingInvitations?: number;
};

export type Capabilities = {
  createOrganization: boolean;
};

export type Session = {
  user: User | null;
  workspaces: Workspace[];
  capabilities: Capabilities;
};
export type AuthSession = {
  user: User;
  workspaces: Workspace[];
  capabilities: Capabilities;
};

export type InstanceInfo = {
  registration: {
    enabled: boolean;
    domainHint: string | null;
  };
  passwordMinLength: number;
};

export type Vault = {
  id: string;
  workspaceId: string;
  name: string;
  repoUrl: string | null;
  provider: string;
  defaultBranch: string;
  syncState: string;
  accessMode: 'workspace' | 'restricted';
  departmentId: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  notesCount: number;
};


export type FolderTocItem = {
  path: string;
  name: string;
  title: string;
  description: string | null;
  updatedAt: string | null;
  visible: boolean;
  manual: boolean;
};

export type FolderToc = {
  path: string;
  title: string;
  description: string;
  sort: 'manual' | 'name' | 'updated';
  includeSubfolders: boolean;
  showDescriptions: boolean;
  order: string[];
  hidden: string[];
  items: FolderTocItem[];
};

export type TreeNode = {
  name: string;
  path: string;
  type: 'dir' | 'md' | 'file';
  title?: string;
  noteType?: string;
  published?: boolean;
  children?: TreeNode[];
};

export type Note = {
  id: string;
  path: string;
  title: string;
  body: string;
  content: string;
  frontmatter: Record<string, unknown>;
  blobSha: string;
  updatedAt: string;
};

export type Commit = {
  sha: string;
  short: string;
  author: string;
  email: string;
  date: string;
  subject: string;
};

export type RepoStatus = {
  branch: string;
  ahead: number;
  behind: number;
  dirty: boolean;
  hasRemote: boolean;
};

export type SearchResult = {
  path: string;
  title: string;
  snippet: string | null;
  type: string | null;
  vaultId?: string;
  vaultName?: string;
};

export type Tab = { path: string; title: string; dirty?: boolean };

export type SshKeyInfo = {
  publicKey: string;
  fingerprint: string;
  provider: string;
  host: string | null;
  user: string;
  port: number;
  keysUrl: string;
  instructions: string;
};

export type CreateVaultResult = {
  vault: Vault;
  notes: number;
  files: number;
  needsKey?: boolean;
  ssh?: SshKeyInfo;
};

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

export type VaultSettings = {
  notesOnlyDefault: boolean;
};

export type VaultSettingsInfo = {
  vault: {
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
  };
  canManageAccess: boolean;
  settings: VaultSettings;
};

export type NoteLinkItem = {
  path: string;
  title: string;
  snippet: string;
  line: number;
};

export type NoteLinks = {
  path: string;
  backlinks: NoteLinkItem[];
  mentions: NoteLinkItem[];
};


export type PathPreview = {
  type: 'file' | 'dir';
  moved: number;
  linksUpdated: number;
  files: { path: string; links: number }[];
};


export type PageSummary = {
  path: string;
  title: string;
  updatedAt: string;
  words: number;
  type: string | null;
};


export type HealthReport = {
  notes: number;
  brokenLinks: { target: string; sources: string[] }[];
  missingFiles: { target: string; kind: 'attachment' | 'note'; sources: string[] }[];
  orphans: { path: string; title: string }[];
  counts: {
    broken: number;
    missingFiles: number;
    orphans: number;
    notes: number;
  };
};

export type ActivityCommit = {
  sha: string;
  short: string;
  author: string;
  email: string;
  date: string;
  subject: string;
  files: { status: string; path: string }[];
};


export type WorkspaceMember = {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'admin' | 'editor' | 'viewer';
  avatarUpdatedAt: string | null;
};

export type InvitationMailStatus =
  | { sent: true }
  | { sent: false; reason: 'not_configured' | 'failed'; error?: string };

export type InvitationRole = 'admin' | 'editor' | 'viewer' | 'head' | 'commenter';

export type InvitationScope = {
  kind: 'department' | 'vault';
  id: string;
  name: string | null;
  role: string | null;
};

export type WorkspaceInvitation = {
  token: string;
  path: string;
  role: 'admin' | 'editor' | 'viewer';
  scopeRole?: string | null;
  departmentId?: string | null;
  vaultId?: string | null;
  expiresAt: string;
  email?: string | null;
  mail?: InvitationMailStatus | null;
};

export type PendingInvitation = {
  id: string;
  role: 'admin' | 'editor' | 'viewer';
  scopeRole: string | null;
  departmentId: string | null;
  departmentName: string | null;
  vaultId: string | null;
  vaultName: string | null;
  email: string | null;
  createdAt: string;
  expiresAt: string;
  createdByName: string | null;
};


export type AdminOverview = {
  users: number;
  organizations: number;
  personal: number;
  vaults: number;
  notes: number;
};

export type AdminWorkspace = {
  id: string;
  name: string;
  kind: string;
  createdAt: string;
  members: number;
  vaults: number;
  ownerName: string | null;
  ownerEmail: string | null;
};

export type AdminUser = {
  id: string;
  name: string;
  email: string;
  isSystemAdmin: boolean;
  createdAt: string;
  workspaces: number;
  avatarUpdatedAt: string | null;
};

export type AuditEntry = {
  id: string;
  action: string;
  entity: string | null;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  workspaceId: string | null;
  workspaceName: string | null;
  ip: string | null;
  ua: string | null;
  meta: Record<string, unknown>;
  createdAt: string;
};

export type AuditQuery = {
  cursor?: string;
  limit?: number;
  action?: string;
  actorId?: string;
  workspaceId?: string;
  from?: string;
  to?: string;
  search?: string;
};

export type MailSettings = {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromName: string;
  fromAddress: string;
  hasPassword: boolean;
  updatedAt: string | null;
};

export type MailSettingsInput = Omit<MailSettings, 'hasPassword' | 'updatedAt'> & {
  password?: string;
};

export type OrganizationCreation = 'everyone' | 'system_admins';

export type InstanceSettings = {
  registration: { allowedDomains: string[] };
  organizationCreation: OrganizationCreation;
  security: { passwordMinLength: number; sessionTtlDays: number };
};

export type InstanceSettingsPatch = {
  registration?: { allowedDomains?: string[] };
  organizationCreation?: OrganizationCreation;
  security?: { passwordMinLength?: number; sessionTtlDays?: number };
};

export type BackupInfo = {
  name: string;
  size: number;
  createdAt: string;
};

export type MaintenanceState = {
  active: boolean;
  reason: string;
};

export type BackupSchedule = {
  enabled: boolean;
  time: string;
  timezone: string;
  retentionDays: number;
};

export type BackupRun = {
  at: string;
  status: 'ok' | 'failed' | 'skipped';
  name?: string;
  size?: number;
  error?: string;
};

export type BackupState = {
  backups: BackupInfo[];
  maintenance: MaintenanceState;
  schedule: BackupSchedule;
  lastRun: BackupRun | null;
  nextRunAt: string | null;
};

export type RestoreResult = {
  ok: true;
  restarting: true;
  manifest: {
    createdAt: string;
    appVersion: string;
  };
  safetyBackup: BackupInfo;
};


export type Department = {
  id: string;
  name: string;
  description: string;
  members: number;
  vaults: number;
  createdAt: string;
};

export type DepartmentMember = {
  id: string;
  name: string;
  email: string;
  role: 'head' | 'editor' | 'viewer';
  avatarUpdatedAt: string | null;
};

export type VaultMember = {
  userId: string;
  name: string;
  email: string;
  avatarUpdatedAt: string | null;
  role: 'admin' | 'editor' | 'commenter' | 'viewer';
};

export type VaultAccessInfo = {
  vault: {
    id: string;
    name: string;
    accessMode: 'workspace' | 'restricted';
    departmentId: string | null;
    workspaceId: string;
    workspaceKind: 'personal' | 'organization';
  };
  workspaceMembers: WorkspaceMember[];
  departments: Array<{ id: string; name: string }>;
  members: VaultMember[];
  canManageWorkspace: boolean;
};


export type CopyNoteResult = {
  note: Note;
  commit: { sha: string; short: string; empty: boolean };
  copiedAttachments: number;
  sourcePath: string;
};


export type CopyFolderResult = {
  path: string;
  files: number;
  attachments: number;
  commit: { sha: string; short: string; empty: boolean };
  syncState: string;
};


export type VaultAccessSummary = {
  id: string;
  name: string;
  accessMode: 'workspace' | 'restricted';
  departmentId: string | null;
  departmentName: string | null;
  explicitMembers: number;
};
