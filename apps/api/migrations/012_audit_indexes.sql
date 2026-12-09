-- Admin audit viewer filters by actor and action while staying ordered by id.
create index if not exists audit_actor_idx on audit_log (actor_id, id desc);
create index if not exists audit_action_idx on audit_log (action, id desc);
