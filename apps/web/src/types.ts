export type User = { id: string; email: string; name: string };

export type Workspace = { id: string; name: string; role: string };

export type Session = { user: User | null; workspaces: Workspace[] };
export type AuthSession = { user: User; workspaces: Workspace[] };

export type Vault = {
  id: string;
  name: string;
  repoUrl: string | null;
  provider: string;
  defaultBranch: string;
  syncState: string;
  lastSyncedAt: string | null;
  createdAt: string;
  notesCount: number;
};

export type TreeNode = {
  name: string;
  path: string;
  type: 'dir' | 'md' | 'file';
  title?: string;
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
};

export type Tab = { path: string; title: string; dirty?: boolean };
