alter table workspaces
  add column if not exists kind text not null default 'personal'
  check (kind in ('personal', 'organization'));

create table if not exists workspace_invitations (
  id          uuid primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  token_hash  text not null unique,
  role        text not null check (role in ('admin', 'editor', 'viewer')),
  created_by  uuid not null references users(id) on delete cascade,
  expires_at  timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists workspace_invitations_workspace_idx
  on workspace_invitations (workspace_id, created_at desc);
