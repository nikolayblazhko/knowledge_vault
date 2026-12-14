-- The public base now exposes the whole repository and follows its folders.
-- The owner only stores title, description, slug and the enabled flag, so the
-- curated draft/published snapshots are no longer needed.
alter table public_bases drop column if exists draft;
alter table public_bases drop column if exists published;

comment on table public_bases is
  'Read-only public view of an entire vault; sections follow repository folders.';
