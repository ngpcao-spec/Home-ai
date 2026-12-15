begin;

set local lock_timeout = '250ms';
set local statement_timeout = '5s';

do $$
declare
  task_name constant text := 'lamthem_live_availability_cleanup';
  task_command constant text :=
    'set statement_timeout = ''5s''; set lock_timeout = ''250ms''; select lamthem.purge_expired_live_availability();';
  task_id bigint;
begin
  if to_regclass('cron.job') is null then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(task_name, 0));
  if exists (
    select 1 from cron.job
    where jobname = task_name and (
      username is distinct from current_user or database is distinct from current_database()
      or command is distinct from task_command
    )
  ) then
    raise exception 'The existing Làm Thêm cleanup job must be reviewed before rollback';
  end if;

  select jobid into task_id from cron.job
    where jobname = task_name;
  if task_id is not null and not cron.unschedule(task_id) then
    raise exception 'Unable to remove the Làm Thêm cleanup job';
  end if;
end $$;

drop function lamthem.purge_expired_live_availability();
drop index lamthem.live_availability_expiry_idx;

commit;
