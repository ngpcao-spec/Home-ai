begin;

set local lock_timeout = '250ms';

create table lamthem.departure_eta_settings (
  singleton boolean primary key default true check (singleton),
  coefficient numeric not null default 1.3 check (coefficient between 1 and 3),
  speed_kmh numeric not null default 25 check (speed_kmh between 1 and 120)
);
insert into lamthem.departure_eta_settings default values;
alter table lamthem.departure_eta_settings enable row level security;
alter table lamthem.departure_eta_settings force row level security;
revoke all on table lamthem.departure_eta_settings from public,anon,authenticated,service_role;

-- Straight-line Haversine uses the approved 6,371 km radius.
-- Keep the previously deployed matching calculation and its radius intact.
create function lamthem.departure_distance_km(
  p_lat double precision,p_lng double precision,p_dest_lat double precision,p_dest_lng double precision
)
returns double precision language sql immutable strict set search_path = '' as $$
  select case when p_lat between -90 and 90 and p_dest_lat between -90 and 90
    and p_lng between -180 and 180 and p_dest_lng between -180 and 180 then
    6371 * 2 * asin(sqrt(least(1.0,
      power(sin(radians(p_dest_lat-p_lat)/2),2)
        + cos(radians(p_lat)) * cos(radians(p_dest_lat)) * power(sin(radians(p_dest_lng-p_lng)/2),2)
    ))) end;
$$;

-- The departure notification and departure time are committed independently of GPS.
create function lamthem.estimate_departure_eta(
  p_owner uuid,p_invitation uuid,p_latitude double precision,p_longitude double precision
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  job lamthem.jobs%rowtype;
  assignment lamthem.recruitment_assignments%rowtype;
  settings lamthem.departure_eta_settings%rowtype;
  calculated_at timestamptz;
  distance_km double precision;
  duration_minutes integer;
begin
  -- Use the same lock order as mission_action to serialize with arrival and cancellation.
  select j.* into job from lamthem.jobs j
  join lamthem.invitations i on i.job_id=j.id
  where i.id=p_invitation and i.worker_id=actor and i.state='accepted' and j.state='confirmed'
  for no key update of j;
  if not found then raise exception 'LAMTHEM_MISSION_ACTION_DENIED' using errcode='42501'; end if;

  select a.* into assignment from lamthem.recruitment_assignments a
  join lamthem.invitations i on i.id=a.invitation_id
  where a.invitation_id=p_invitation and i.worker_id=actor and i.state='accepted'
  for no key update of a;
  if not found then raise exception 'LAMTHEM_MISSION_ACTION_DENIED' using errcode='42501'; end if;
  if assignment.departure_eta_state is not null then
    return jsonb_build_object('owner',actor,'status',assignment.departure_eta_state);
  end if;

  calculated_at := clock_timestamp();
  if assignment.departed_at is null or assignment.arrived_at is not null
    or assignment.cancelled_at is not null or assignment.interruption_at is not null
    or calculated_at < assignment.departed_at or calculated_at >= assignment.departed_at + interval '2 minutes' then
    return jsonb_build_object('owner',actor,'status','not_available');
  end if;

  select * into settings from lamthem.departure_eta_settings where singleton;
  if found then
    select lamthem.departure_distance_km(p_latitude,p_longitude,l.latitude,l.longitude) into distance_km
    from lamthem.match_job_locations l where l.job_id=job.id and l.job_revision=job.version;
  end if;

  if distance_km is null then
    update lamthem.recruitment_assignments set departure_eta_state='unavailable' where invitation_id=p_invitation;
    return jsonb_build_object('owner',actor,'status','unavailable');
  end if;

  duration_minutes := case when distance_km=0 then 0
    else greatest(1,round(distance_km::numeric * settings.coefficient / settings.speed_kmh * 60)::integer) end;
  update lamthem.recruitment_assignments set
    departure_eta_state='estimated',
    departure_eta_minutes=duration_minutes,
    departure_eta_at=assignment.departed_at + make_interval(mins=>duration_minutes),
    departure_eta_coefficient=settings.coefficient,
    departure_eta_speed_kmh=settings.speed_kmh
  where invitation_id=p_invitation;

  return jsonb_build_object('owner',actor,'status','estimated');
end;
$$;

create function public.lamthem_estimate_departure_eta(
  p_owner uuid,p_invitation uuid,p_latitude double precision,p_longitude double precision
)
returns jsonb language sql security invoker set search_path = ''
return lamthem.estimate_departure_eta(p_owner,p_invitation,p_latitude,p_longitude);

revoke all on function lamthem.departure_distance_km(double precision,double precision,double precision,double precision),
  lamthem.estimate_departure_eta(uuid,uuid,double precision,double precision),
  public.lamthem_estimate_departure_eta(uuid,uuid,double precision,double precision)
  from public,anon,authenticated,service_role;
grant execute on function lamthem.estimate_departure_eta(uuid,uuid,double precision,double precision),
  public.lamthem_estimate_departure_eta(uuid,uuid,double precision,double precision) to authenticated;

-- Retire the old provider and quota writers while preserving their historical records and catalogs.
revoke execute on function lamthem.google_departure_available(integer),
  lamthem.claim_google_departure_estimate(uuid,uuid,integer),lamthem.finish_google_departure_estimate(uuid,uuid,boolean),
  public.lamthem_google_departure_available(integer),public.lamthem_claim_google_departure_estimate(uuid,uuid,integer),
  public.lamthem_finish_google_departure_estimate(uuid,uuid,boolean) from service_role;

-- Nullable columns are a catalog-only change. Do not wait for a production lock.
lock table only lamthem.recruitment_assignments in access exclusive mode nowait;
alter table lamthem.recruitment_assignments
  add column departure_eta_state text,
  add column departure_eta_minutes integer,
  add column departure_eta_at timestamptz,
  add column departure_eta_coefficient numeric,
  add column departure_eta_speed_kmh numeric,
  add constraint lamthem_departure_eta_consistent check (
    case
      when departure_eta_state is null or departure_eta_state='unavailable' then
        (departure_eta_state is null or departed_at is not null)
        and departure_eta_minutes is null and departure_eta_at is null
        and departure_eta_coefficient is null and departure_eta_speed_kmh is null
      when departure_eta_state='estimated' then
        departed_at is not null and departure_eta_minutes is not null and departure_eta_minutes>=0
        and departure_eta_at is not null and departure_eta_at=departed_at+make_interval(mins=>departure_eta_minutes)
        and departure_eta_coefficient is not null and departure_eta_coefficient between 1 and 3
        and departure_eta_speed_kmh is not null and departure_eta_speed_kmh between 1 and 120
      else false
    end
  ) not valid;


create or replace function lamthem.mission_participation(p_invitation uuid,p_worker_view boolean,p_now timestamptz)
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
    'departure_eta',case when a.departed_at is not null then jsonb_build_object(
      'state',coalesce(a.departure_eta_state,'unavailable'),
      'minutes',a.departure_eta_minutes,'arrives_at',a.departure_eta_at) end,
    'actions',case when p_worker_view and j.state='confirmed' and i.state='accepted'
        and lamthem.has_first_reservation(j.id,i.worker_id,(r.terms->>'first_start')::timestamptz) then
      to_jsonb(lamthem.mission_actions(a,(r.terms->>'first_start')::timestamptz,b.first_day_end,b.last_end,b.in_slot,p_now)) else '[]'::jsonb end)
  from lamthem.recruitment_assignments a join lamthem.invitations i on i.id=a.invitation_id
  join lamthem.jobs j on j.id=i.job_id join lamthem.invitation_recruitments r on r.job_id=j.id
  cross join lateral lamthem.mission_bounds(j.id,(r.terms->>'first_start')::timestamptz,p_now) b
  where a.invitation_id=p_invitation;
$$;

commit;
