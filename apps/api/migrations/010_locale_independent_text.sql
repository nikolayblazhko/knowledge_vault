-- Postgres lower(), upper() and ILIKE fold case according to the database
-- collation. A database created with the C locale (our test cluster does
-- this) leaves Cyrillic untouched, so search misses text that differs only
-- in case. An explicit ICU collation removes the dependency on initdb.

create collation if not exists public.vault_und (
  provider = icu,
  locale = 'und',
  deterministic = true
);

create or replace function public.vault_lower(value text)
returns text
language sql
immutable
strict
parallel safe
as $$ select lower(value collate public.vault_und) $$;

comment on function public.vault_lower(text) is
  'Locale-independent lower() based on the ICU und collation';

-- The generated vector used the database collation as well, so the same
-- note produced different lexemes depending on initdb settings.
alter table notes drop column search_vector;

alter table notes add column search_vector tsvector generated always as (
  setweight(to_tsvector('russian', public.vault_lower(coalesce(title, ''))), 'A') ||
  setweight(to_tsvector('english', public.vault_lower(coalesce(title, ''))), 'A') ||
  setweight(to_tsvector('russian', public.vault_lower(coalesce(body, ''))), 'B') ||
  setweight(to_tsvector('english', public.vault_lower(coalesce(body, ''))), 'B')
) stored;

create index notes_search_idx on notes using gin (search_vector);

-- Replace the plain title index with one on the normalized expression used
-- by the substring fallback.
drop index if exists notes_title_trgm_idx;
create index notes_title_trgm_idx on notes using gin (public.vault_lower(title) gin_trgm_ops);
