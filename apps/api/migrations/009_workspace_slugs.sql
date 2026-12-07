alter table workspaces add column if not exists slug text;

-- Backfill readable latin slugs for existing rows; the id suffix keeps them unique.
update workspaces
   set slug = coalesce(
         nullif(trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g')), ''),
         case kind when 'organization' then 'org' else 'me' end
       ) || '-' || left(replace(id::text, '-', ''), 8)
 where slug is null;

alter table workspaces alter column slug set not null;

create unique index if not exists workspaces_slug_key on workspaces (slug);
