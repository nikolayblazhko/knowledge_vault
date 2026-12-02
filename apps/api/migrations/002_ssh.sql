alter table vaults add column if not exists ssh_public_key text;
alter table vaults add column if not exists ssh_private_enc text;
alter table vaults add column if not exists ssh_fingerprint text;

create index if not exists vaults_pending_idx
  on vaults (created_at)
  where sync_state = 'awaiting_key';
