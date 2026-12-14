-- Public knowledge base: an owner-curated, read-only snapshot of selected notes.
-- `draft` is what the owner edits; `published` is the snapshot visitors read.
create table if not exists public_bases (
  id uuid primary key default gen_random_uuid(),
  vault_id uuid not null unique references vaults(id) on delete cascade,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  slug text not null unique,
  enabled boolean not null default false,
  title text not null default '',
  description text not null default '',
  draft jsonb not null default '{"title":"","description":"","sections":[]}'::jsonb,
  published jsonb,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists public_bases_workspace_idx on public_bases (workspace_id);
