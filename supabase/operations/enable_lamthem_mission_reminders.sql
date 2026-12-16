-- Manual activation after validating the test-request inventory and the target.
begin;

set local lock_timeout = '250ms';

do $$
declare
  task_name constant text := 'lamthem_mission_reminders';
  task_schedule constant text := '* * * * *';
  task_command constant text :=
    'set statement_timeout = ''5s''; select lamthem.process_mission_reminders();';
begin
  if to_regclass('cron.job') is null or to_regprocedure('cron.schedule(text,text,text)') is null then
    raise exception 'pg_cron with named jobs is required';
  end if;
  if not coalesce((select rolbypassrls or rolsuper from pg_roles where rolname=current_user),false)
    or not has_function_privilege(current_user,'lamthem.process_mission_reminders(timestamptz,integer)','execute') then
    raise exception 'The scheduler role cannot process the private reminder queue';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(task_name,0));

  if exists (
    select from lamthem.mission_reminders m join lamthem.invitations i on i.id=m.invitation_id
    join lamthem.jobs j on j.id=i.job_id
    where m.processed_at is null and upper(ltrim(j.description)) like 'RECETTE P7%'
  ) then raise exception 'LAMTHEM_PHASE_7_TEST_REMINDERS_PENDING'; end if;

  if exists (
    select from cron.job where jobname=task_name and (
      username is distinct from current_user or database is distinct from current_database()
      or schedule is distinct from task_schedule or command is distinct from task_command or active is not true
    )
  ) then raise exception 'An existing Làm Thêm reminder job has different settings'; end if;

  if not exists (select from cron.job where jobname=task_name) then
    perform cron.schedule(task_name,task_schedule,task_command);
  end if;
end;
$$;

commit;
