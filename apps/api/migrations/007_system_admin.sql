alter table users
  add column if not exists is_system_admin boolean not null default false;

-- On an existing installation the first registered user becomes the system admin.
update users
   set is_system_admin = true
 where id = (select id from users order by created_at asc limit 1)
   and not exists (select 1 from users where is_system_admin);
