begin;

set local lock_timeout = '250ms';
set local statement_timeout = '5s';

create index live_availability_expiry_idx on lamthem.live_availability (ends_at, user_id);

create function lamthem.purge_expired_live_availability()
returns integer
language sql
security invoker
set search_path = ''
set row_security = off
as $$
  with due as materialized (
    select user_id
    from lamthem.live_availability
    where ends_at <= statement_timestamp()
    order by ends_at, user_id
    limit 500
    for update skip locked
  ),
  removed as (
    delete from lamthem.live_availability as availability
    using due
    where availability.user_id = due.user_id
      and availability.ends_at <= statement_timestamp()
    returning 1
  )
  select count(*)::integer from removed;
$$;

revoke execute on function lamthem.purge_expired_live_availability()
  from public, anon, authenticated, service_role;

commit;
