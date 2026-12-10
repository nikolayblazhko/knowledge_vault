-- Invitations can target a department or a single vault instead of the whole workspace.
-- Workspace-scoped invitations keep department_id/vault_id/scope_role empty.
alter table workspace_invitations
  add column if not exists department_id uuid references departments(id) on delete cascade,
  add column if not exists vault_id uuid references vaults(id) on delete cascade,
  add column if not exists scope_role text;

alter table workspace_invitations
  add constraint workspace_invitations_scope_check check (
    (department_id is null and vault_id is null and scope_role is null)
    or (
      department_id is not null
      and vault_id is null
      and scope_role in ('head', 'editor', 'viewer')
    )
    or (
      vault_id is not null
      and department_id is null
      and scope_role in ('admin', 'editor', 'commenter', 'viewer')
    )
  );

create index if not exists workspace_invitations_department_idx
  on workspace_invitations (department_id, created_at desc)
  where department_id is not null;

create index if not exists workspace_invitations_vault_idx
  on workspace_invitations (vault_id, created_at desc)
  where vault_id is not null;
