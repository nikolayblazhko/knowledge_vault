alter table workspace_invitations
  add column if not exists email text;

create index if not exists workspace_invitations_expiry_idx
  on workspace_invitations (expires_at);
