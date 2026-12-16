begin;

set local lock_timeout = '250ms';

-- Persist only the declared times and the optional duration, never a departure point.
lock table only lamthem.recruitment_assignments, only lamthem.invitation_events in access exclusive mode nowait;
alter table lamthem.recruitment_assignments
  add column departed_at timestamptz,
  add column arrived_at timestamptz,
  add column work_started_at timestamptz,
  add column work_reported_at timestamptz,
  add column work_confirmed_at timestamptz,
  add column work_disputed_at timestamptz,
  add column work_dispute_reason text,
  add column interruption_at timestamptz,
  add column interruption_by uuid,
  add column interruption_reason text,
  add column interruption_decision text,
  add column interruption_resolved_at timestamptz,
  add column interruption_dispute_reason text,
  add column interruption_released_slots jsonb not null default '[]',
  add column cancelled_at timestamptz,
  add column estimate_claimed_at timestamptz,
  add column estimate_seconds integer,
  add constraint lamthem_assignment_lifecycle_order check (
    (departed_at is null or departed_at >= confirmed_at)
    and (arrived_at is null or arrived_at >= coalesce(departed_at,confirmed_at))
    and (work_started_at is null or (arrived_at is not null and work_started_at >= arrived_at))
    and (work_reported_at is null or (work_started_at is not null and work_reported_at >= work_started_at))
    and (cancelled_at is null or (cancelled_at >= greatest(confirmed_at,departed_at,arrived_at) and work_started_at is null))
    and (estimate_claimed_at is null or (departed_at is not null and estimate_claimed_at >= departed_at))
    and (estimate_seconds is null or (estimate_claimed_at is not null and estimate_seconds >= 0))
  ),
  add constraint lamthem_assignment_resolution_order check (
    (work_confirmed_at is null or (work_reported_at is not null and work_confirmed_at >= work_reported_at
      and work_disputed_at is null and interruption_at is null))
    and (work_disputed_at is null or (work_reported_at is not null and work_disputed_at >= work_reported_at and interruption_at is null))
    and (work_disputed_at is null) = (work_dispute_reason is null)
    and (work_dispute_reason is null or char_length(trim(work_dispute_reason)) between 1 and 500)
    and num_nulls(interruption_at,interruption_by,interruption_reason) in (0,3)
    and (interruption_at is null or (work_started_at is not null and interruption_at >= greatest(work_started_at,work_reported_at)))
    and (interruption_reason is null or char_length(trim(interruption_reason)) between 1 and 500)
    and (interruption_decision is null or interruption_decision in ('agreed','disputed'))
    and (interruption_decision is null) = (interruption_resolved_at is null)
    and (interruption_resolved_at is null or (interruption_at is not null and interruption_resolved_at >= interruption_at))
    and coalesce(interruption_decision='disputed',false) = (interruption_dispute_reason is not null)
    and (interruption_dispute_reason is null or char_length(trim(interruption_dispute_reason)) between 1 and 500)
    and jsonb_typeof(interruption_released_slots)='array'
    and (coalesce(interruption_decision='agreed',false) or interruption_released_slots='[]'::jsonb)
  );

alter table lamthem.invitation_events drop constraint invitation_events_kind_check,
  add constraint invitation_events_kind_check check (kind in (
    'received','accepted','worker_accepted','worker_refused','unavailable','filled',
    'worker_departed','worker_arrived','worker_started','worker_reported','worker_cancelled',
    'work_confirmed','work_disputed','interruption_reported','interruption_agreed','interruption_disputed'
  ));

-- Store the actual mode chosen for each new wave. Existing wave receipts are immutable.
do $wave_mode$
declare
  definition text := replace(pg_get_functiondef('lamthem.invitation_wave(uuid,uuid,text,text,boolean,text[],text[],uuid)'::regprocedure), E'\r\n', E'\n');
  old_fragment text := $old$'remaining',remaining,'expires_at',deadline,'status',case when p_key is null then 'ready' else 'sent' end)$old$;
  new_fragment text := $new$'remaining',remaining,'expires_at',deadline,'mode',p_mode,'status',case when p_key is null then 'ready' else 'sent' end)$new$;
begin
  if length(definition) - length(replace(definition,old_fragment,'')) <> length(old_fragment) then
    raise exception 'LAMTHEM_PHASE_9_WAVE_BASELINE_CHANGED';
  end if;
  execute replace(definition,old_fragment,new_fragment);
end;
$wave_mode$;

create function lamthem.mission_bounds(p_job uuid,p_first timestamptz,p_now timestamptz)
returns table (first_day_end timestamptz,last_end timestamptz,in_slot boolean)
language sql stable set search_path = '' as $$
  select max(s.ends_at) filter (where (s.starts_at at time zone 'Asia/Ho_Chi_Minh')::date = (p_first at time zone 'Asia/Ho_Chi_Minh')::date),
    max(s.ends_at),coalesce(bool_or(p_now >= s.starts_at and p_now < s.ends_at),false)
  from lamthem.job_slots s where s.job_id=p_job;
$$;

create function lamthem.mission_actions(p_assignment lamthem.recruitment_assignments,p_first timestamptz,
  p_first_day_end timestamptz,p_last timestamptz,p_in_slot boolean,p_now timestamptz)
returns text[] language sql stable set search_path = '' as $$
  select case when p_assignment.cancelled_at is not null or p_assignment.work_reported_at is not null
    or p_assignment.interruption_at is not null or p_first is null
    then '{}'::text[]
    else array_remove(array[
      case when p_assignment.departed_at is null and p_assignment.arrived_at is null and p_now < p_first_day_end
        and (p_now at time zone 'Asia/Ho_Chi_Minh')::date = (p_first at time zone 'Asia/Ho_Chi_Minh')::date then 'depart' end,
      case when p_assignment.arrived_at is null and p_now < p_first_day_end
        and (p_now at time zone 'Asia/Ho_Chi_Minh')::date = (p_first at time zone 'Asia/Ho_Chi_Minh')::date then 'arrive' end,
      case when p_assignment.arrived_at is not null and p_assignment.work_started_at is null and p_in_slot then 'start' end,
      case when p_assignment.work_started_at is not null and p_now >= p_last then 'report' end,
      case when p_assignment.work_started_at is null and p_now < p_first then 'cancel' end
    ],null) end;
$$;

create function lamthem.mission_resolution_actions(p_assignment lamthem.recruitment_assignments,p_actor uuid,p_requester uuid)
returns text[] language sql immutable set search_path = '' as $$
  select case
    when p_assignment.work_started_at is null or p_assignment.cancelled_at is not null
      or p_assignment.work_confirmed_at is not null or p_assignment.work_disputed_at is not null
      or p_assignment.interruption_decision is not null then '{}'::text[]
    when p_assignment.interruption_at is not null then case when p_assignment.interruption_by <> p_actor
      then array['agree_interruption','dispute_interruption'] else '{}'::text[] end
    when p_assignment.work_reported_at is not null and p_actor=p_requester then array['confirm_work','dispute_work','interrupt']
    else array['interrupt'] end;
$$;

-- Private projection. Callers must first verify the worker or the requester.
create function lamthem.mission_participation(p_invitation uuid,p_worker_view boolean,p_now timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('state',case
      when a.cancelled_at is not null then 'cancelled'
      when a.interruption_decision='agreed' then 'interrupted'
      when a.interruption_decision='disputed' then 'interruption_disputed'
      when a.interruption_at is not null then 'interruption_pending'
      when a.work_disputed_at is not null then 'work_disputed'
      when a.work_confirmed_at is not null then 'work_confirmed'
      when a.work_reported_at is not null then 'reported'
      when b.last_end <= p_now then 'scheduled_end'
      when a.work_started_at is not null then 'working'
      when a.arrived_at is not null then 'arrived'
      when a.departed_at is not null then 'departed'
      when a.reconfirmed_at is not null then 'reconfirmed' else 'confirmed' end,
    'departed_at',a.departed_at,'arrived_at',a.arrived_at,'started_at',a.work_started_at,
    'reported_at',a.work_reported_at,'cancelled_at',a.cancelled_at,
    'work_confirmed_at',a.work_confirmed_at,'work_disputed_at',a.work_disputed_at,'work_dispute_reason',a.work_dispute_reason,
    'settlement_status',case when a.work_confirmed_at is not null then 'pending' end,
    'interruption',case when a.interruption_at is not null then jsonb_build_object(
      'at',a.interruption_at,'reported_by',case when a.interruption_by=i.worker_id then 'worker' else 'requester' end,
      'reason',a.interruption_reason,'decision',a.interruption_decision,'resolved_at',a.interruption_resolved_at,
      'dispute_reason',a.interruption_dispute_reason,'released_slots',a.interruption_released_slots) end,
    'resolution_actions',case when j.state='confirmed' and i.state='accepted' then
      to_jsonb(lamthem.mission_resolution_actions(a,case when p_worker_view then i.worker_id else j.requester_id end,j.requester_id))
      else '[]'::jsonb end,
    'estimate_status',case when a.departed_at is null then null when a.estimate_seconds is null then 'unavailable' else 'estimated' end,
    'estimate_seconds',a.estimate_seconds,'estimated_arrival_at',a.departed_at + make_interval(secs=>a.estimate_seconds),
    'actions',case when p_worker_view and j.state='confirmed' and i.state='accepted'
        and lamthem.has_first_reservation(j.id,i.worker_id,(r.terms->>'first_start')::timestamptz) then
      to_jsonb(lamthem.mission_actions(a,(r.terms->>'first_start')::timestamptz,b.first_day_end,b.last_end,b.in_slot,p_now)) else '[]'::jsonb end)
  from lamthem.recruitment_assignments a join lamthem.invitations i on i.id=a.invitation_id
  join lamthem.jobs j on j.id=i.job_id join lamthem.invitation_recruitments r on r.job_id=j.id
  cross join lateral lamthem.mission_bounds(j.id,(r.terms->>'first_start')::timestamptz,p_now) b
  where a.invitation_id=p_invitation;
$$;

-- Infer a legacy automatic wave only when the saved hash proves its mode and radius.
create function lamthem.mission_wave_mode(p_offer lamthem.invitations)
returns text language sql stable set search_path = '' as $$
  select coalesce(w.receipt->>'mode',case when w.payload_hash=sha256(convert_to(
    jsonb_build_array('auto',p_offer.radius,false,'[]'::jsonb,w.receipt->'candidates')::text,'UTF8')) then 'auto' end)
  from lamthem.invitation_waves w where w.job_id=p_offer.job_id and w.request_key=p_offer.wave_key;
$$;

-- The cancellation caller holds the job lock.
create function lamthem.replace_cancelled_worker(p_offer lamthem.invitations,p_requester uuid,p_now timestamptz)
returns text language plpgsql set search_path = '' as $$
declare
  snapshot jsonb;
  people jsonb;
  candidates text[];
  deadline timestamptz;
  wave_id uuid := gen_random_uuid();
begin
  if exists (select from lamthem.invitation_recruitments where job_id=p_offer.job_id and stopped_at is not null) then return 'stopped'; end if;
  if lamthem.mission_wave_mode(p_offer) is distinct from 'auto' then return 'selection_required'; end if;
  if exists (select from lamthem.invitations where job_id=p_offer.job_id and state='open' and expires_at>p_now) then return 'wave_open'; end if;

  snapshot := lamthem.match_snapshot(p_requester,p_offer.job_id,p_offer.radius,'auto',false,p_now);
  if snapshot->>'status' <> 'ok' or (snapshot->>'remaining')::integer < 1 then return 'unavailable'; end if;
  with eligible as materialized (
    select l.worker_id,c.item,c.rank from lamthem.worker_activities l
    join lamthem.jobs j on j.id=p_offer.job_id and j.activity_id=l.activity_id and l.active
    join jsonb_array_elements(snapshot->'candidates') with ordinality c(item,rank)
      on c.item->>'id'=lamthem.match_candidate_key(j.id,l.worker_id)
    where not exists(select from lamthem.invitations i where i.job_id=j.id and i.worker_id=l.worker_id)
  ), chosen as (
    select * from eligible e order by (e.rank=(select min(rank) from eligible where item->>'rating' is null)) desc nulls last,e.rank
    limit 2
  )
  select coalesce(jsonb_agg(jsonb_build_object('worker',worker_id,'distance_m',(item->>'distance_m')::int) order by rank),'[]'::jsonb),
    coalesce(array_agg(item->>'id' order by rank),'{}'::text[]) into people,candidates from chosen;
  if cardinality(candidates)=0 then return 'empty'; end if;

  deadline := lamthem.invitation_deadline((lamthem.invitation_terms(p_offer.job_id)->>'first_start')::timestamptz,p_now);
  insert into lamthem.invitation_waves (job_id,request_key,payload_hash,receipt)
    values(p_offer.job_id,wave_id,sha256(convert_to(p_offer.id::text,'UTF8')),
      jsonb_build_object('count',cardinality(candidates),'candidates',candidates,'remaining',(snapshot->>'remaining')::integer,
        'expires_at',deadline,'mode','auto','status','sent','replacement_for',p_offer.id));
  with sent as (
    insert into lamthem.invitations(job_id,wave_key,worker_id,radius,distance_m,sent_at,expires_at)
      select p_offer.job_id,wave_id,c.worker,p_offer.radius,c.distance_m,p_now,deadline
      from jsonb_to_recordset(people) c(worker uuid,distance_m integer)
    returning id,worker_id
  )
  insert into lamthem.invitation_events(recipient_id,invitation_id,kind,happened_at)
    select worker_id,id,'received',p_now from sent;
  return 'sent';
end;
$$;

create function lamthem.mission_action(p_owner uuid,p_invitation uuid,p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  job lamthem.jobs%rowtype;
  offer lamthem.invitations%rowtype;
  assignment lamthem.recruitment_assignments%rowtype;
  first_start timestamptz;
  bounds record;
  now_at timestamptz;
  previous_at timestamptz;
  replacement text;
  event_kind text;
begin
  if p_action is null or p_action not in ('depart','arrive','start','report','cancel') then
    raise exception 'LAMTHEM_MISSION_ACTION_INVALID' using errcode='22023';
  end if;
  select * into offer from lamthem.invitations where id=p_invitation and worker_id=actor and state='accepted';
  if not found then raise exception 'LAMTHEM_MISSION_ACTION_DENIED' using errcode='42501'; end if;

  -- Serialize against acceptances, schedule edits, reconfirmations and the existing reminder job.
  select * into job from lamthem.jobs where id=offer.job_id for no key update;
  if p_action='cancel' then perform 1 from lamthem.profiles where user_id=actor for no key update; end if;
  select * into assignment from lamthem.recruitment_assignments where invitation_id=p_invitation for no key update;
  if not found or job.state is distinct from 'confirmed' then raise exception 'LAMTHEM_MISSION_ACTION_DENIED' using errcode='42501'; end if;

  previous_at := case p_action when 'depart' then assignment.departed_at when 'arrive' then assignment.arrived_at
    when 'start' then assignment.work_started_at when 'report' then assignment.work_reported_at else assignment.cancelled_at end;
  if previous_at is not null then return jsonb_build_object('owner',actor,'status','already_recorded','at',previous_at,'estimate',false); end if;
  now_at := clock_timestamp();
  select (terms->>'first_start')::timestamptz into first_start from lamthem.invitation_recruitments where job_id=job.id;
  select * into bounds from lamthem.mission_bounds(job.id,first_start,now_at);
  if not lamthem.has_first_reservation(job.id,actor,first_start)
    or not (p_action=any(lamthem.mission_actions(assignment,first_start,bounds.first_day_end,bounds.last_end,bounds.in_slot,now_at))) then
    return jsonb_build_object('owner',actor,'status','not_available','estimate',false);
  end if;

  update lamthem.recruitment_assignments a set
    departed_at=case when p_action='depart' then now_at else a.departed_at end,
    arrived_at=case when p_action='arrive' then now_at else a.arrived_at end,
    work_started_at=case when p_action='start' then now_at else a.work_started_at end,
    work_reported_at=case when p_action='report' then now_at else a.work_reported_at end,
    cancelled_at=case when p_action='cancel' then now_at else a.cancelled_at end
  where a.invitation_id=p_invitation;

  if p_action in ('arrive','cancel') then
    update lamthem.mission_reminders set processed_at=now_at where invitation_id=p_invitation and processed_at is null;
  end if;
  if p_action='cancel' then
    delete from lamthem.match_bookings where worker_id=actor and job_id=job.id;
    replacement := lamthem.replace_cancelled_worker(offer,job.requester_id,now_at);
  end if;

  event_kind := case p_action when 'depart' then 'worker_departed' when 'arrive' then 'worker_arrived'
    when 'start' then 'worker_started' when 'report' then 'worker_reported' else 'worker_cancelled' end;
  insert into lamthem.invitation_events(recipient_id,invitation_id,kind,happened_at)
    values(job.requester_id,p_invitation,event_kind,now_at);
  return jsonb_build_object('owner',actor,'status','recorded','at',now_at,'replacement',replacement,
    'estimate',p_action='depart' and exists(select from lamthem.match_job_locations where job_id=job.id and job_revision=job.version));
end;
$$;

create function lamthem.mission_resolution(p_owner uuid,p_invitation uuid,p_action text,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  offer lamthem.invitations%rowtype;
  job lamthem.jobs%rowtype;
  assignment lamthem.recruitment_assignments%rowtype;
  reason text := nullif(trim(p_reason),'');
  now_at timestamptz;
  previous_at timestamptz;
  event_kind text;
  released jsonb := '[]';
begin
  if p_action is null or p_action not in ('confirm_work','dispute_work','interrupt','agree_interruption','dispute_interruption')
    or octet_length(coalesce(p_reason,''))>2000
    or ((p_action in ('dispute_work','interrupt','dispute_interruption')) is distinct from (reason is not null))
    or char_length(reason)>500 then
    raise exception 'LAMTHEM_MISSION_RESOLUTION_INVALID' using errcode='22023';
  end if;

  select i.* into offer from lamthem.invitations i join lamthem.jobs j on j.id=i.job_id
    where i.id=p_invitation and i.state='accepted' and actor in (i.worker_id,j.requester_id);
  if not found then raise exception 'LAMTHEM_MISSION_RESOLUTION_DENIED' using errcode='42501'; end if;
  select * into job from lamthem.jobs where id=offer.job_id and state='confirmed' for no key update;
  if not found or (p_action in ('confirm_work','dispute_work') and actor<>job.requester_id) then
    raise exception 'LAMTHEM_MISSION_RESOLUTION_DENIED' using errcode='42501';
  end if;
  if p_action='agree_interruption' then
    perform 1 from lamthem.profiles where user_id=offer.worker_id for no key update;
  end if;
  select * into assignment from lamthem.recruitment_assignments where invitation_id=p_invitation for no key update;
  if not found or (p_action in ('agree_interruption','dispute_interruption') and assignment.interruption_by=actor) then
    raise exception 'LAMTHEM_MISSION_RESOLUTION_DENIED' using errcode='42501';
  end if;

  previous_at := case p_action
    when 'confirm_work' then assignment.work_confirmed_at when 'dispute_work' then assignment.work_disputed_at
    when 'interrupt' then case when assignment.interruption_by=actor then assignment.interruption_at end
    when 'agree_interruption' then case when assignment.interruption_decision='agreed' then assignment.interruption_resolved_at end
    else case when assignment.interruption_decision='disputed' then assignment.interruption_resolved_at end end;
  if previous_at is not null then return jsonb_build_object('owner',actor,'status','already_recorded','at',previous_at); end if;
  if not (p_action=any(lamthem.mission_resolution_actions(assignment,actor,job.requester_id))) then
    return jsonb_build_object('owner',actor,'status','not_available');
  end if;

  now_at := clock_timestamp();
  if p_action='agree_interruption' then
    -- Only release slots still in the future at agreement. Keep the frozen terms and a record of every release.
    with slots as (
      delete from lamthem.match_bookings where job_id=job.id and worker_id=offer.worker_id and starts_at>now_at
      returning starts_at,ends_at
    )
    select coalesce(jsonb_agg(jsonb_build_object('start',starts_at,'end',ends_at) order by starts_at),'[]'::jsonb) into released from slots;
    update lamthem.mission_reminders set processed_at=now_at where invitation_id=p_invitation and processed_at is null;
  end if;

  update lamthem.recruitment_assignments a set
    work_confirmed_at=case when p_action='confirm_work' then now_at else a.work_confirmed_at end,
    work_disputed_at=case when p_action='dispute_work' then now_at else a.work_disputed_at end,
    work_dispute_reason=case when p_action='dispute_work' then reason else a.work_dispute_reason end,
    interruption_at=case when p_action='interrupt' then now_at else a.interruption_at end,
    interruption_by=case when p_action='interrupt' then actor else a.interruption_by end,
    interruption_reason=case when p_action='interrupt' then reason else a.interruption_reason end,
    interruption_decision=case p_action when 'agree_interruption' then 'agreed' when 'dispute_interruption' then 'disputed' else a.interruption_decision end,
    interruption_resolved_at=case when p_action in ('agree_interruption','dispute_interruption') then now_at else a.interruption_resolved_at end,
    interruption_dispute_reason=case when p_action='dispute_interruption' then reason else a.interruption_dispute_reason end,
    interruption_released_slots=case when p_action='agree_interruption' then released else a.interruption_released_slots end
  where a.invitation_id=p_invitation;

  event_kind := case p_action when 'confirm_work' then 'work_confirmed' when 'dispute_work' then 'work_disputed'
    when 'interrupt' then 'interruption_reported' when 'agree_interruption' then 'interruption_agreed' else 'interruption_disputed' end;
  insert into lamthem.invitation_events(recipient_id,invitation_id,kind,happened_at)
    values(case when actor=job.requester_id then offer.worker_id else job.requester_id end,p_invitation,event_kind,now_at);
  return jsonb_build_object('owner',actor,'status','recorded','at',now_at);
end;
$$;

-- Only the Edge service can claim the attempt. Commit this claim before calling Routes.
create function public.lamthem_claim_departure_estimate(p_worker uuid,p_invitation uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  destination jsonb;
begin
  update lamthem.recruitment_assignments a set estimate_claimed_at=clock_timestamp()
  from lamthem.invitations i join lamthem.jobs j on j.id=i.job_id
  join lamthem.match_job_locations l on l.job_id=j.id and l.job_revision=j.version
  where a.invitation_id=p_invitation and i.id=a.invitation_id and i.worker_id=p_worker
    and i.state='accepted' and j.state='confirmed' and a.departed_at is not null
    and a.arrived_at is null and a.cancelled_at is null and a.estimate_claimed_at is null
    and clock_timestamp() < a.departed_at + interval '2 minutes'
  returning jsonb_build_object('longitude',l.longitude,'latitude',l.latitude) into destination;
  return destination;
end;
$$;

create function public.lamthem_record_departure_estimate(p_worker uuid,p_invitation uuid,p_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_seconds is null or p_seconds not between 0 and 86400 then
    raise exception 'LAMTHEM_ESTIMATE_INVALID' using errcode='22023';
  end if;
  update lamthem.recruitment_assignments a set estimate_seconds=p_seconds
  from lamthem.invitations i where a.invitation_id=p_invitation and i.id=a.invitation_id and i.worker_id=p_worker
    and i.state='accepted' and a.estimate_claimed_at is not null and a.estimate_seconds is null
    and a.arrived_at is null and a.cancelled_at is null;
  return found;
end;
$$;

create function public.lamthem_mission_action(p_owner uuid,p_invitation uuid,p_action text)
returns jsonb language sql security invoker set search_path = '' as $$
  select lamthem.mission_action(p_owner,p_invitation,p_action);
$$;

create function public.lamthem_mission_resolution(p_owner uuid,p_invitation uuid,p_action text,p_reason text)
returns jsonb language sql security invoker set search_path = '' as $$
  select lamthem.mission_resolution(p_owner,p_invitation,p_action,p_reason);
$$;

create function lamthem.mission_invitation_detail(p_owner uuid,p_invitation uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := lamthem.reminder_invitation_detail(p_owner,p_invitation);
  state jsonb := lamthem.mission_participation(p_invitation,true,statement_timestamp());
begin
  if state is null then return result; end if;
  if state->>'state'='cancelled' then result := jsonb_set(result,'{invitation,state}','"cancelled"'); end if;
  return jsonb_set(result,'{invitation,mission}',state);
end;
$$;

create function lamthem.mission_inbox(p_owner uuid,p_accepted boolean,p_before uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := lamthem.invitation_inbox(p_owner,p_accepted,p_before,null);
begin
  if not p_accepted then return result; end if;
  return jsonb_set(result,'{invitations}',coalesce((
    select jsonb_agg(case when a.cancelled_at is null then c.item else jsonb_set(c.item,'{state}','"cancelled"') end order by c.position)
    from jsonb_array_elements(result->'invitations') with ordinality c(item,position)
    left join lamthem.recruitment_assignments a on a.invitation_id=(c.item->>'id')::uuid
  ),'[]'::jsonb));
end;
$$;

create function lamthem.mission_recruitment_progress(p_owner uuid,p_job_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := lamthem.reminder_recruitment_progress(p_owner,p_job_id);
  now_at timestamptz := statement_timestamp();
  cards jsonb;
  overview jsonb;
  replacement jsonb;
begin
  with parts as materialized (
    select c.item,c.position,state.details
    from jsonb_array_elements(result->'invitations') with ordinality c(item,position)
    cross join lateral (select case when c.item->>'state'='accepted' then
      lamthem.mission_participation((c.item->>'id')::uuid,false,now_at) end as details) state
  )
  select coalesce(jsonb_agg(case when details is null then item
      when details->>'state'='cancelled' then (item-'presence') || jsonb_build_object('state','cancelled','mission',details)
      else item || jsonb_build_object('mission',details) end order by position),'[]'::jsonb),
    jsonb_build_object('total',count(details),'cancelled',count(*) filter (where details->>'state'='cancelled'),
      'disputed',count(*) filter (where details->>'state' in ('work_disputed','interruption_disputed')),
      'interruptions_pending',count(*) filter (where details->>'state'='interruption_pending'),
      'resolved',count(*) filter (where details->>'state' in ('work_confirmed','interrupted')),
      'working',count(*) filter (where details->>'state'='working'),
      'reported',count(*) filter (where details->>'state'='reported'))
  into cards,overview from parts;
  if (overview->>'total')::integer>0 then
    overview := overview || jsonb_build_object('state',case
      when (overview->>'disputed')::integer>0 then 'disputed'
      when (overview->>'interruptions_pending')::integer>0 then 'interruption_pending'
      when (overview->>'resolved')::integer>0 and (overview->>'resolved')::integer=(overview->>'total')::integer-(overview->>'cancelled')::integer then 'resolved'
      when (result->>'confirmed')::integer=0 then case when result->>'state'='stopped' or
        (select min(starts_at) from lamthem.job_slots where job_id=p_job_id)<=now_at then 'cancelled' else 'recruiting' end
      when (overview->>'reported')::integer=(result->>'confirmed')::integer then 'reported'
      when not exists(select from lamthem.job_slots where job_id=p_job_id and ends_at>now_at) then 'scheduled_end'
      when (overview->>'working')::integer>0 then 'working' else 'confirmed' end);
    result := result || jsonb_build_object('mission',overview);
  end if;
  if (overview->>'cancelled')::integer>0 and (result->>'remaining')::integer>0 and result->>'state'<>'stopped'
    and (select min(starts_at) from lamthem.job_slots where job_id=p_job_id)>now_at then
    select jsonb_build_object('mode',coalesce(lamthem.mission_wave_mode(i),case when j.mode='favorites' then 'favorites' else 'manual' end),
      'radius',i.radius) into replacement
    from lamthem.invitations i join lamthem.recruitment_assignments a on a.invitation_id=i.id
    join lamthem.jobs j on j.id=i.job_id
    where i.job_id=p_job_id and a.cancelled_at is not null order by a.cancelled_at desc,i.id limit 1;
    result := result || jsonb_build_object('replacement',replacement);
  end if;
  return jsonb_set(result,'{invitations}',cards);
end;
$$;

create function lamthem.mission_upcoming(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  now_at timestamptz := statement_timestamp();
begin
  return jsonb_build_object('owner',actor,'upcoming',(
    select lamthem.invitation_item(i,r.terms,p.display_name,true,now_at) || jsonb_build_object(
      'next_slot',jsonb_build_object('start',b.starts_at,'end',b.ends_at),
      'presence',lamthem.presence_status(a.reconfirmed_at,(r.terms->>'first_start')::timestamptz,
        lamthem.has_first_reservation(j.id,actor,(r.terms->>'first_start')::timestamptz),now_at),
      'mission',lamthem.mission_participation(i.id,true,now_at))
    from lamthem.invitations i join lamthem.recruitment_assignments a on a.invitation_id=i.id
    join lamthem.invitation_recruitments r on r.job_id=i.job_id
    join lamthem.jobs j on j.id=i.job_id and j.state='confirmed'
    join lamthem.profiles p on p.user_id=j.requester_id
    join lateral (
      select s.starts_at,s.ends_at from lamthem.match_bookings s
      where s.job_id=j.id and s.worker_id=actor and (s.ends_at>now_at or a.work_started_at is not null)
      order by (s.ends_at<=now_at),case when s.ends_at>now_at then s.starts_at end,
        case when s.ends_at<=now_at then s.ends_at end desc limit 1
    ) b on true
    where i.worker_id=actor and i.state='accepted' and a.cancelled_at is null and a.work_reported_at is null
      and a.interruption_decision is distinct from 'agreed'
    order by (b.ends_at<=now_at),b.starts_at,j.id limit 1
  ));
end;
$$;

create function public.lamthem_mission_invitation_detail(p_owner uuid,p_invitation uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.mission_invitation_detail(p_owner,p_invitation);
$$;

create function public.lamthem_mission_inbox(p_owner uuid,p_accepted boolean,p_before uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.mission_inbox(p_owner,p_accepted,p_before);
$$;

create function public.lamthem_mission_recruitment_progress(p_owner uuid,p_job_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.mission_recruitment_progress(p_owner,p_job_id);
$$;

create function public.lamthem_mission_upcoming(p_owner uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.mission_upcoming(p_owner);
$$;

revoke all on function lamthem.mission_bounds(uuid,timestamptz,timestamptz),
  lamthem.mission_actions(lamthem.recruitment_assignments,timestamptz,timestamptz,timestamptz,boolean,timestamptz),
  lamthem.mission_resolution_actions(lamthem.recruitment_assignments,uuid,uuid),
  lamthem.mission_participation(uuid,boolean,timestamptz),lamthem.mission_wave_mode(lamthem.invitations),
  lamthem.replace_cancelled_worker(lamthem.invitations,uuid,timestamptz),
  lamthem.mission_action(uuid,uuid,text),lamthem.mission_resolution(uuid,uuid,text,text),lamthem.mission_invitation_detail(uuid,uuid),lamthem.mission_inbox(uuid,boolean,uuid),
  lamthem.mission_recruitment_progress(uuid,uuid),lamthem.mission_upcoming(uuid),
  public.lamthem_claim_departure_estimate(uuid,uuid),public.lamthem_record_departure_estimate(uuid,uuid,integer),
  public.lamthem_mission_action(uuid,uuid,text),public.lamthem_mission_resolution(uuid,uuid,text,text),public.lamthem_mission_invitation_detail(uuid,uuid),
  public.lamthem_mission_inbox(uuid,boolean,uuid),public.lamthem_mission_recruitment_progress(uuid,uuid),public.lamthem_mission_upcoming(uuid)
  from public,anon,authenticated,service_role;

grant execute on function lamthem.mission_action(uuid,uuid,text),lamthem.mission_resolution(uuid,uuid,text,text),lamthem.mission_invitation_detail(uuid,uuid),
  lamthem.mission_inbox(uuid,boolean,uuid),lamthem.mission_recruitment_progress(uuid,uuid),lamthem.mission_upcoming(uuid),
  public.lamthem_mission_action(uuid,uuid,text),public.lamthem_mission_resolution(uuid,uuid,text,text),public.lamthem_mission_invitation_detail(uuid,uuid),
  public.lamthem_mission_inbox(uuid,boolean,uuid),public.lamthem_mission_recruitment_progress(uuid,uuid),public.lamthem_mission_upcoming(uuid)
  to authenticated;
grant execute on function public.lamthem_claim_departure_estimate(uuid,uuid),public.lamthem_record_departure_estimate(uuid,uuid,integer)
  to service_role;

commit;
