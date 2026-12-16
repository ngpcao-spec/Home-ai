begin;

set local lock_timeout = '250ms';
lock table only lamthem.recruitment_assignments, only lamthem.invitation_events in access exclusive mode nowait;

do $$
begin
  if exists (select from lamthem.recruitment_assignments where departed_at is not null or arrived_at is not null
    or work_started_at is not null or work_reported_at is not null or cancelled_at is not null)
    or exists (select from lamthem.invitation_events where kind in
      ('worker_departed','worker_arrived','worker_started','worker_reported','worker_cancelled',
       'work_confirmed','work_disputed','interruption_reported','interruption_agreed','interruption_disputed')) then
    raise exception 'LAMTHEM_PHASE_9_HAS_HISTORY';
  end if;
end;
$$;

do $wave_mode$
declare
  definition text := replace(pg_get_functiondef('lamthem.invitation_wave(uuid,uuid,text,text,boolean,text[],text[],uuid)'::regprocedure), E'\r\n', E'\n');
  current_fragment text := $current$'remaining',remaining,'expires_at',deadline,'mode',p_mode,'status',case when p_key is null then 'ready' else 'sent' end)$current$;
  previous_fragment text := $previous$'remaining',remaining,'expires_at',deadline,'status',case when p_key is null then 'ready' else 'sent' end)$previous$;
begin
  if length(definition) - length(replace(definition,current_fragment,'')) <> length(current_fragment) then
    raise exception 'LAMTHEM_PHASE_9_WAVE_BASELINE_CHANGED';
  end if;
  execute replace(definition,current_fragment,previous_fragment);
end;
$wave_mode$;

drop function public.lamthem_mission_action(uuid,uuid,text),public.lamthem_mission_resolution(uuid,uuid,text,text),public.lamthem_mission_invitation_detail(uuid,uuid),
  public.lamthem_mission_inbox(uuid,boolean,uuid),public.lamthem_mission_recruitment_progress(uuid,uuid),public.lamthem_mission_upcoming(uuid),
  public.lamthem_claim_departure_estimate(uuid,uuid),public.lamthem_record_departure_estimate(uuid,uuid,integer);
drop function lamthem.mission_action(uuid,uuid,text),lamthem.mission_resolution(uuid,uuid,text,text),lamthem.mission_invitation_detail(uuid,uuid),lamthem.mission_inbox(uuid,boolean,uuid),
  lamthem.mission_recruitment_progress(uuid,uuid),lamthem.mission_upcoming(uuid);
drop function lamthem.mission_participation(uuid,boolean,timestamptz),lamthem.replace_cancelled_worker(lamthem.invitations,uuid,timestamptz);
drop function lamthem.mission_wave_mode(lamthem.invitations);
drop function lamthem.mission_actions(lamthem.recruitment_assignments,timestamptz,timestamptz,timestamptz,boolean,timestamptz),
  lamthem.mission_resolution_actions(lamthem.recruitment_assignments,uuid,uuid),
  lamthem.mission_bounds(uuid,timestamptz,timestamptz);

alter table lamthem.invitation_events drop constraint invitation_events_kind_check,
  add constraint invitation_events_kind_check check (kind in ('received','accepted','worker_accepted','worker_refused','unavailable','filled'));
alter table lamthem.recruitment_assignments drop constraint lamthem_assignment_lifecycle_order,
  drop constraint lamthem_assignment_resolution_order,
  drop column departed_at,drop column arrived_at,drop column work_started_at,drop column work_reported_at,
  drop column cancelled_at,drop column estimate_claimed_at,drop column estimate_seconds,
  drop column work_confirmed_at,drop column work_disputed_at,drop column work_dispute_reason,
  drop column interruption_at,drop column interruption_by,drop column interruption_reason,drop column interruption_decision,
  drop column interruption_resolved_at,drop column interruption_dispute_reason,drop column interruption_released_slots;

commit;
