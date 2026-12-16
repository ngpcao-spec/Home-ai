begin;

set local lock_timeout = '250ms';

lock table only lamthem.recruitment_assignments, only lamthem.mission_reminders in access exclusive mode nowait;

do $$
begin
  if to_regclass('cron.job') is not null then
    if exists (select from cron.job where jobname='lamthem_mission_reminders' and active) then
      raise exception 'LAMTHEM_PHASE_8_STOP_SCHEDULER_FIRST';
    end if;
  end if;
  if exists (select from lamthem.recruitment_assignments where reconfirmed_at is not null)
    or exists (select from lamthem.mission_reminders where published_at is not null) then
    raise exception 'LAMTHEM_PHASE_8_HAS_HISTORY';
  end if;
end;
$$;

drop function public.lamthem_notification_center(uuid);
drop function public.lamthem_upcoming_reminder_mission(uuid);
drop function public.lamthem_reminder_recruitment_progress(uuid,uuid);
drop function public.lamthem_reminder_invitation_detail(uuid,uuid);
drop function public.lamthem_reconfirm_presence(uuid,uuid);
drop function lamthem.notification_center(uuid);
drop function lamthem.upcoming_reminder_mission(uuid);
drop function lamthem.reminder_recruitment_progress(uuid,uuid);
drop function lamthem.reminder_invitation_detail(uuid,uuid);
drop function lamthem.reconfirm_presence(uuid,uuid);
drop function lamthem.presence_status(timestamptz,timestamptz,boolean,timestamptz);
drop function lamthem.process_mission_reminders(timestamptz,integer);
drop trigger lamthem_stage_mission_reminders on lamthem.recruitment_assignments;
drop function lamthem.stage_mission_reminders();
drop function lamthem.mission_reminder_windows(timestamptz);
drop function lamthem.has_first_reservation(uuid,uuid,timestamptz);
drop table lamthem.mission_reminders;
alter table lamthem.recruitment_assignments drop column reconfirmed_at;

commit;
