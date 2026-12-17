-- Pause the pilot and abandon pending transport attempts. Keep subscriptions,
-- enrollment keys, events, reminders, conversations, and delivery history.
begin;
update lamthem.push_settings set enabled=false where singleton;
do $$
begin
  if to_regclass('cron.job') is not null then
    if exists(select from cron.job where jobname='lamthem_web_push') then
      perform cron.alter_job(jobid::bigint,active=>false) from cron.job where jobname='lamthem_web_push';
    end if;
  end if;
end;
$$;
delete from lamthem.push_dispatch_tickets where purpose='dispatch';
update lamthem.push_deliveries set status='obsolete',lease=null,finished_at=clock_timestamp(),result_code='rollback'
  where status in ('pending','leased');
commit;
