-- Stop only the optional Làm Thêm Web Push schedule.
begin;
do $$
begin
  if to_regclass('cron.job') is not null then
    if exists (select from cron.job where jobname='lamthem_web_push') then
      perform cron.unschedule('lamthem_web_push');
    end if;
  end if;
end;
$$;
update lamthem.push_settings set enabled=false where singleton;
update lamthem.push_devices set disabled_at=clock_timestamp(),disabled_reason='revoked',
  endpoint=null,p256dh=null,auth_key=null where disabled_at is null;
update lamthem.push_deliveries set status='obsolete',lease=null,finished_at=clock_timestamp(),result_code='rollback'
  where status in ('pending','leased');
drop trigger if exists lamthem_push_invitation on lamthem.invitation_events;
drop trigger if exists lamthem_push_reminder on lamthem.mission_reminders;
drop trigger if exists lamthem_push_chat on lamthem.chat_messages;
drop trigger if exists lamthem_push_review_open on lamthem.recruitment_assignments;
drop trigger if exists lamthem_push_review_publication on lamthem.reviews;
revoke execute on function public.lamthem_push_claim(text,integer),public.lamthem_push_finish(jsonb) from service_role;
commit;
