create extension if not exists pg_trgm;

create table users (
  id            uuid primary key,
  email         text not null unique,
  name          text not null,
  password_hash text not null,
  created_at    timestamptz not null default now()
);

create table sessions (
  id         uuid primary key,
  user_id    uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index sessions_user_idx on sessions (user_id);

create table workspaces (
  id         uuid primary key,
  name       text not null,
  created_at timestamptz not null default now()
);

create table memberships (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  user_id      uuid not null references users(id) on delete cascade,
  role         text not null check (role in ('owner', 'admin', 'editor', 'commenter', 'viewer')),
  created_at   timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table vaults (
  id              uuid primary key,
  workspace_id    uuid not null references workspaces(id) on delete cascade,
  name            text not null,
  repo_url        text,
  provider        text not null default 'local',
  default_branch  text not null default 'main',
  token_enc       text,
  sync_state      text not null default 'ok',
  last_synced_at  timestamptz,
  created_at      timestamptz not null default now()
);
create index vaults_workspace_idx on vaults (workspace_id);

create table notes (
  id           uuid primary key,
  vault_id     uuid not null references vaults(id) on delete cascade,
  path         text not null,
  title        text not null default '',
  frontmatter  jsonb not null default '{}'::jsonb,
  body         text not null default '',
  blob_sha     text not null default '',
  updated_at   timestamptz not null default now(),
  search_vector tsvector generated always as (
    setweight(to_tsvector('russian', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('russian', coalesce(body, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(body, '')), 'B')
  ) stored
);
create unique index notes_vault_path_idx on notes (vault_id, path);
create index notes_search_idx on notes using gin (search_vector);
create index notes_title_trgm_idx on notes using gin (title gin_trgm_ops);

create table links (
  id          bigserial primary key,
  vault_id    uuid not null references vaults(id) on delete cascade,
  src_path    text not null,
  target_path text not null,
  kind        text not null default 'wiki'
);
create index links_src_idx on links (vault_id, src_path);
create index links_target_idx on links (vault_id, target_path);

create table audit_log (
  id           bigserial primary key,
  workspace_id uuid,
  actor_id     uuid,
  action       text not null,
  entity       text,
  meta         jsonb not null default '{}'::jsonb,
  ip           text,
  ua           text,
  created_at   timestamptz not null default now()
);
create index audit_ws_idx on audit_log (workspace_id, created_at desc);
