-- The public base is now a documentation site: visitors see only notes with
-- `publish: true` in the YAML frontmatter. The owner controls the home page and
-- may opt new notes under selected folders into publication automatically.
alter table public_bases
  add column if not exists home_path text,
  add column if not exists new_notes_mode text not null default 'closed',
  add column if not exists folder_paths text[] not null default '{}';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'public_bases_new_notes_mode_check'
  ) then
    alter table public_bases
      add constraint public_bases_new_notes_mode_check
      check (new_notes_mode in ('closed', 'folder'));
  end if;
end $$;

comment on table public_bases is
  'Read-only documentation site over notes marked publish: true in frontmatter.';
