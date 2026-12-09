alter table users
  add column if not exists avatar_mime text,
  add column if not exists avatar_data text,
  add column if not exists avatar_updated_at timestamptz;
