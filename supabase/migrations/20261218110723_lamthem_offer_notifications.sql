begin;

set local lock_timeout = '2s';

-- Keep the historical timestamps unknown for rows created before this migration.
alter table lamthem.invitation_events add column recorded_at timestamptz;
alter table lamthem.invitation_events alter column recorded_at set default clock_timestamp();
alter table lamthem.push_deliveries
  add column queued_at timestamptz,
  add column provider_sent_at timestamptz,
  add column provider_replied_at timestamptz;
alter table lamthem.push_deliveries alter column queued_at set default clock_timestamp();

create or replace function public.lamthem_push_claim(p_public_key text,p_limit integer default 50)
returns jsonb language sql security definer set search_path = '' as $$
  with settings as (
    select 1 from lamthem.push_settings where singleton and enabled and public_key=p_public_key
  ), ready as materialized (
    select y.*,case y.kind when 'received' then 0
      when 'message' then 1 when 'mission_24h' then 1 when 'presence_2h' then 1
      when 'presence_1h' then 1 when 'presence_30m' then 1 else 2 end as priority
    from lamthem.push_deliveries y,settings
    where y.status in ('pending','leased') and y.next_at<=statement_timestamp()
    order by priority,y.next_at,y.id limit least(100,greatest(1,p_limit)) for update of y skip locked
  ), checked as (
    select r.id,coalesce(r.attempts<3 and r.valid_until>statement_timestamp()
      and d.disabled_at is null and d.public_key=p_public_key and s.id is not null
      and (d.expires_at is null or d.expires_at>statement_timestamp())
      and lamthem.push_relevant(y,d,statement_timestamp()),false) as live
    from ready r join lamthem.push_deliveries y on y.id=r.id
    join lamthem.push_devices d on d.binding=y.binding
    left join auth.sessions s on s.id=d.session_id and s.user_id=d.owner and (s.not_after is null or s.not_after>statement_timestamp())
  ), claimed as (
    update lamthem.push_deliveries y set
      status=case when c.live then 'leased' when y.attempts=3 then 'failed' else 'obsolete' end,
      lease=case when c.live then gen_random_uuid() end,
      next_at=statement_timestamp()+interval '90 seconds',
      attempts=y.attempts+c.live::int,
      attempted_at=case when c.live then statement_timestamp() else y.attempted_at end,
      finished_at=case when not c.live then statement_timestamp() end,
      result_code=case when not c.live then case when y.attempts=3 then 'lease_expired' else 'stale' end end
    from checked c where y.id=c.id returning y.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',y.id,'lease',y.lease,'binding',y.binding,'kind',y.kind,
    'valid_until',y.valid_until,'invitation',y.invitation_id,'occurred_at',y.occurred_at,'attempt',y.attempts,'endpoint',d.endpoint,'p256dh',d.p256dh,'auth',d.auth_key)
    order by r.priority,r.next_at,r.id)
    filter(where y.status='leased'),'[]'::jsonb)
  from claimed y join ready r on r.id=y.id join lamthem.push_devices d on d.binding=y.binding;
$$;

create or replace function public.lamthem_push_finish(p_results jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare count_done integer;
begin
  if jsonb_typeof(p_results) is distinct from 'array' or jsonb_array_length(p_results)>100 then
    raise exception 'LAMTHEM_PUSH_RECEIPTS' using errcode='22023';
  end if;
  with updated as (
    update lamthem.push_deliveries y set
      status=case when r.outcome='accepted' then 'accepted'
        when r.outcome='stale' then 'obsolete'
        when r.outcome='retry' and y.attempts<3 and wait.retry_at<y.valid_until then 'pending'
        else 'failed' end,
      lease=null,next_at=wait.retry_at,
      finished_at=case when not (r.outcome='retry' and y.attempts<3 and wait.retry_at<y.valid_until)
        then statement_timestamp() end,
      result_code=r.code,provider_ms=r.ms,provider_sent_at=r.sent_at,provider_replied_at=r.replied_at
    from jsonb_to_recordset(p_results) r(id uuid,lease uuid,outcome text,code text,ms integer,delay integer,
      sent_at timestamptz,replied_at timestamptz)
    cross join lateral (select statement_timestamp()+make_interval(secs=>least(900,greatest(0,coalesce(r.delay,0)))) as retry_at) wait
    where y.id=r.id and y.lease=r.lease and y.status='leased'
      and r.outcome in ('accepted','invalid','failed','retry','stale')
    returning y.binding,r.outcome
  ), disabled as (
    update lamthem.push_devices d set disabled_at=statement_timestamp(),disabled_reason='invalid',
      endpoint=null,p256dh=null,auth_key=null where d.disabled_at is null
      and d.binding in (select binding from updated where outcome='invalid') returning 1
  )
  select count(*) into count_done from updated;
  return count_done;
end;
$$;

create or replace function lamthem.push_submit(purpose text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  dispatch_key text;
  project_url text;
  ticket uuid;
  signature text;
  dispatch_at timestamptz := clock_timestamp();
begin
  if purpose is null or purpose not in ('bootstrap','probe','dispatch') then return null; end if;
  if purpose='dispatch' and (
    not exists (select from lamthem.push_settings where singleton and enabled)
    or not exists (select from lamthem.push_deliveries where status in ('pending','leased') and next_at<=dispatch_at)
  ) then return null; end if;
  select decrypted_secret into dispatch_key from vault.decrypted_secrets where name='lamthem_push_dispatch_key';
  select decrypted_secret into project_url from vault.decrypted_secrets where name='lamthem_push_project_url';
  if not coalesce(dispatch_key ~ '^[a-f0-9]{64}$',false)
    or not coalesce(project_url ~ '^https://[a-z0-9]{20}\.supabase\.co$',false) then
    return null;
  end if;
  delete from lamthem.push_dispatch_tickets where expires_at<=statement_timestamp();
  insert into lamthem.push_dispatch_tickets(purpose,expires_at)
  values(purpose,statement_timestamp()+interval '90 seconds') returning id into ticket;
  signature := encode(extensions.hmac(convert_to('lamthem-web-push/v1/'||ticket::text,'UTF8'),decode(dispatch_key,'hex'),'sha256'),'hex');
  return net.http_post(url=>project_url||'/functions/v1/lamthem-web-push',
    headers=>jsonb_build_object('Content-Type','application/json',
      'x-lamthem-push-ticket',ticket::text,'x-lamthem-push-signature',signature),
    body=>'{}'::jsonb,timeout_milliseconds=>45000);
end;
$$;
create function lamthem.push_wake_on_delivery()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  wake_at timestamptz := clock_timestamp();
begin
  if current_setting('lamthem.push_wake_queued',true)='yes' or not exists (
    select from newly_queued where status='pending' and next_at<=wake_at and valid_until>wake_at
  ) then return null; end if;

  -- pg_net sends only after commit. The outbox and the existing Cron own recovery.
  if lamthem.push_submit('dispatch') is not null then
    perform set_config('lamthem.push_wake_queued','yes',true);
  end if;
  return null;
exception when others then
  raise log 'LAMTHEM_PUSH_WAKE %',sqlstate;
  return null;
end;
$$;

create trigger lamthem_push_wake_on_delivery after insert on lamthem.push_deliveries
referencing new table as newly_queued for each statement execute function lamthem.push_wake_on_delivery();

create function lamthem.broadcast_worker_offer()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name='invitation_events' then
    if exists (select from lamthem.invitations
      where id=new.invitation_id and worker_id=new.recipient_id and state='open') then
      perform realtime.send(jsonb_build_object('id',new.invitation_id,'at',new.happened_at),
        'offer','lamthem-offer-user:'||new.recipient_id,true);
    end if;
  else
    perform realtime.send(jsonb_build_object('id',new.id,'at',new.decided_at),
      'closed','lamthem-offer-user:'||new.worker_id,true);
  end if;
  return null;
exception when others then
  raise log 'LAMTHEM_OFFER_BROADCAST %',sqlstate;
  return null;
end;
$$;

create trigger lamthem_broadcast_new_offer after insert on lamthem.invitation_events
for each row when (new.kind='received') execute function lamthem.broadcast_worker_offer();

create trigger lamthem_broadcast_closed_offer after update of state on lamthem.invitations
for each row when (old.state='open' and new.state<>'open') execute function lamthem.broadcast_worker_offer();

revoke all on function lamthem.push_wake_on_delivery(),lamthem.broadcast_worker_offer()
from public,anon,authenticated,service_role;

create policy lamthem_offer_receive on realtime.messages for select to authenticated
  using (extension='broadcast' and topic=(select realtime.topic()) and topic='lamthem-offer-user:'||(select auth.uid())::text
    and (select coalesce(auth.jwt()->>'is_anonymous','false')<>'true'));

create policy lamthem_offer_own_channel on realtime.messages as restrictive for select to anon,authenticated
  using (coalesce(topic,(select realtime.topic()),'') not like 'lamthem-offer-user:%'
    or (extension='broadcast' and topic=(select realtime.topic()) and topic='lamthem-offer-user:'||(select auth.uid())::text
      and (select coalesce(auth.jwt()->>'is_anonymous','false')<>'true')));

create policy lamthem_offer_server_events on realtime.messages as restrictive for insert to anon,authenticated
  with check (coalesce(topic,(select realtime.topic()),'') not like 'lamthem-offer-user:%');

commit;
