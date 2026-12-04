create table if not exists departments (
  id           uuid primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name         text not null,
  description  text not null default '',
  created_at   timestamptz not null default now(),
  unique (workspace_id, name)
);
create index if not exists departments_workspace_idx on departments (workspace_id);

create table if not exists department_members (
  department_id uuid not null references departments(id) on delete cascade,
  user_id       uuid not null references users(id) on delete cascade,
  role          text not null check (role in ('head', 'editor', 'viewer')),
  created_at    timestamptz not null default now(),
  primary key (department_id, user_id)
);
create index if not exists department_members_user_idx on department_members (user_id);

alter table vaults
  add column if not exists department_id uuid references departments(id) on delete set null,
  add column if not exists access_mode text not null default 'workspace'
    check (access_mode in ('workspace', 'restricted'));
create index if not exists vaults_department_idx on vaults (department_id);

create table if not exists vault_members (
  vault_id   uuid not null references vaults(id) on delete cascade,
  user_id    uuid not null references users(id) on delete cascade,
  role       text not null check (role in ('admin', 'editor', 'commenter', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (vault_id, user_id)
);
create index if not exists vault_members_user_idx on vault_members (user_id);
