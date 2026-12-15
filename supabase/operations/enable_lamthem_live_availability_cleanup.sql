-- Run explicitly on the target after applying the versioned cleanup migration.
begin;

set local lock_timeout = '250ms';
set local statement_timeout = '5s';
set local row_security = off;

do $$
declare
  task_name constant text := 'lamthem_live_availability_cleanup';
  task_schedule constant text := '*/5 * * * *';
  task_command constant text :=
    'set statement_timeout = ''5s''; set lock_timeout = ''250ms''; select lamthem.purge_expired_live_availability();';
begin
  if to_regclass('cron.job') is null or to_regprocedure('cron.schedule(text,text,text)') is null then
    raise exception 'pg_cron with named jobs is required on this database';
  end if;
  if not has_function_privilege(current_user, 'lamthem.purge_expired_live_availability()', 'EXECUTE')
    or not has_table_privilege(current_user, 'lamthem.live_availability', 'SELECT')
    or not has_table_privilege(current_user, 'lamthem.live_availability', 'UPDATE')
    or not has_table_privilege(current_user, 'lamthem.live_availability', 'DELETE') then
    raise exception 'The scheduler role lacks cleanup privileges';
  end if;

  -- With row_security off, this fails if the role would be filtered by RLS.
  perform 1 from lamthem.live_availability limit 0;
  perform pg_advisory_xact_lock(hashtextextended(task_name, 0));

  if exists (
    select 1 from cron.job
    where jobname = task_name and (
      username is distinct from current_user or database is distinct from current_database()
      or schedule is distinct from task_schedule or command is distinct from task_command or active is not true
    )
  ) then
    raise exception 'An existing Làm Thêm cleanup job has different settings';
  end if;

  if not exists (select 1 from cron.job where jobname = task_name) then
    perform cron.schedule(task_name, task_schedule, task_command);
  end if;
end $$;

commit;
