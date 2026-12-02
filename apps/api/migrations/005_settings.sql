alter table users add column if not exists settings jsonb not null default '{}'::jsonb;
alter table vaults add column if not exists settings jsonb not null default '{}'::jsonb;
