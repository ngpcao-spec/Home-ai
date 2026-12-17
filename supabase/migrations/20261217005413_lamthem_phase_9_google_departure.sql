begin;

set local lock_timeout = '250ms';
lock table only lamthem.recruitment_assignments in access exclusive mode nowait;

-- This status and the counter are business records. Google route values never enter PostgreSQL.
alter table lamthem.recruitment_assignments add column google_estimate_state text
  check (google_estimate_state is null
    or (google_estimate_state in ('pending','computed','unavailable') and estimate_claimed_at is not null));

create table lamthem.departure_route_usage (
  month_start date primary key check (extract(day from month_start)=1),
  attempts integer not null check (attempts>0)
);
alter table lamthem.departure_route_usage enable row level security;
revoke all on table lamthem.departure_route_usage from public,anon,authenticated,service_role;

create function lamthem.google_departure_available(p_monthly_cap integer)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_monthly_cap>0 and p_monthly_cap>coalesce((
    select u.attempts from lamthem.departure_route_usage u
    where u.month_start=date_trunc('month',now() at time zone 'Asia/Ho_Chi_Minh')::date
  ),0),false);
$$;

create function lamthem.claim_google_departure_estimate(p_worker uuid,p_invitation uuid,p_monthly_cap integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  destination record;
  claimed_at timestamptz;
begin
  if p_monthly_cap is null or p_monthly_cap<=0 then return null; end if;

  select a.departed_at,l.longitude,l.latitude into destination
  from lamthem.recruitment_assignments a
  join lamthem.invitations i on i.id=a.invitation_id
  join lamthem.jobs j on j.id=i.job_id
  join lamthem.match_job_locations l on l.job_id=j.id and l.job_revision=j.version
  where a.invitation_id=p_invitation and i.worker_id=p_worker and i.state='accepted'
    and j.state='confirmed' and a.departed_at is not null and a.arrived_at is null
    and a.cancelled_at is null and a.interruption_at is null and a.estimate_claimed_at is null
  for no key update of a;
  if not found then return null; end if;
  claimed_at := clock_timestamp();
  if claimed_at < destination.departed_at or claimed_at >= destination.departed_at + interval '2 minutes' then return null; end if;

  -- Both the last monthly unit and this departure are reserved before the external call.
  insert into lamthem.departure_route_usage as u (month_start,attempts)
    values(date_trunc('month',claimed_at at time zone 'Asia/Ho_Chi_Minh')::date,1)
    on conflict (month_start) do update set attempts=u.attempts+1 where u.attempts<p_monthly_cap;
  if not found then return null; end if;

  update lamthem.recruitment_assignments
  set estimate_claimed_at=claimed_at,google_estimate_state='pending'
  where invitation_id=p_invitation;
  return jsonb_build_object('longitude',destination.longitude,'latitude',destination.latitude);
end;
$$;

create function lamthem.finish_google_departure_estimate(p_worker uuid,p_invitation uuid,p_computed boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target jsonb;
begin
  update lamthem.recruitment_assignments a set google_estimate_state=case
    when p_computed is true and a.arrived_at is null and a.cancelled_at is null and a.interruption_at is null
      and j.state='confirmed' then 'computed'
    else 'unavailable' end
  from lamthem.invitations i join lamthem.jobs j on j.id=i.job_id
  where a.invitation_id=p_invitation and i.id=a.invitation_id and i.worker_id=p_worker
    and i.state='accepted' and a.google_estimate_state='pending'
  returning case when a.google_estimate_state='computed'
    then jsonb_build_object('job',j.id,'departed_at',a.departed_at) end into target;
  return target;
end;
$$;

create function public.lamthem_google_departure_available(p_monthly_cap integer)
returns boolean language sql stable security invoker set search_path = ''
return lamthem.google_departure_available(p_monthly_cap);

create function public.lamthem_claim_google_departure_estimate(p_worker uuid,p_invitation uuid,p_monthly_cap integer)
returns jsonb language sql security invoker set search_path = ''
return lamthem.claim_google_departure_estimate(p_worker,p_invitation,p_monthly_cap);

create function public.lamthem_finish_google_departure_estimate(p_worker uuid,p_invitation uuid,p_computed boolean)
returns jsonb language sql security invoker set search_path = ''
return lamthem.finish_google_departure_estimate(p_worker,p_invitation,p_computed);

create function lamthem.can_read_departure_broadcast(p_topic text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt()->>'is_anonymous'),'false')<>'true' and exists(
    select 1 from lamthem.jobs j
    where j.id=case when p_topic ~ '^lamthem-departure:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
      then split_part(p_topic,':',2)::uuid end
      and j.requester_id=(select auth.uid()) and j.state='confirmed'
  );
$$;

-- Realtime queries this policy to authorize a private channel. No message is inserted here.
create policy lamthem_receive_departure_estimate on realtime.messages for select to authenticated
using (extension='broadcast' and topic=(select realtime.topic())
  and (select lamthem.can_read_departure_broadcast(realtime.topic())));

revoke all on function lamthem.google_departure_available(integer),
  lamthem.claim_google_departure_estimate(uuid,uuid,integer),lamthem.finish_google_departure_estimate(uuid,uuid,boolean),
  public.lamthem_google_departure_available(integer),public.lamthem_claim_google_departure_estimate(uuid,uuid,integer),
  public.lamthem_finish_google_departure_estimate(uuid,uuid,boolean)
  from public,anon,authenticated,service_role;
grant execute on function lamthem.google_departure_available(integer),
  lamthem.claim_google_departure_estimate(uuid,uuid,integer),lamthem.finish_google_departure_estimate(uuid,uuid,boolean),
  public.lamthem_google_departure_available(integer),public.lamthem_claim_google_departure_estimate(uuid,uuid,integer),
  public.lamthem_finish_google_departure_estimate(uuid,uuid,boolean) to service_role;

revoke all on function lamthem.can_read_departure_broadcast(text) from public,anon,authenticated,service_role;
grant execute on function lamthem.can_read_departure_broadcast(text) to authenticated;

-- Retain the previous functions and history while retiring their write path.
revoke execute on function public.lamthem_claim_departure_estimate(uuid,uuid),
  public.lamthem_record_departure_estimate(uuid,uuid,integer) from service_role;

commit;
