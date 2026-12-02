create table if not exists jobs (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null,
  vault_id   uuid references vaults(id) on delete cascade,
  status     text not null default 'queued',
  attempts   int not null default 0,
  run_at     timestamptz not null default now(),
  locked_at  timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists jobs_ready_idx
  on jobs (status, run_at)
  where status = 'queued';

create unique index if not exists jobs_pending_push_idx
  on jobs (vault_id)
  where kind = 'push' and status in ('queued', 'running');
