begin;

set local lock_timeout = '500ms';

create table lamthem.push_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  public_key text check (public_key ~ '^B[A-Za-z0-9_-]{86}$'),
  check (not enabled or public_key is not null)
);
insert into lamthem.push_settings default values;

create table lamthem.push_pilot_accounts (
  user_id uuid primary key references lamthem.profiles(user_id) on delete cascade,
  slot smallint not null unique check (slot in (1,2))
);

-- Only explicitly registered pilot fixtures may bypass recipe suppression, and
-- only for the invitation/chat exercises. Historic reminders still stay silent.
create table lamthem.push_pilot_trials (
  job_id uuid primary key references lamthem.jobs(id) on delete cascade
);

create table lamthem.push_dispatch_tickets (
  id uuid primary key default gen_random_uuid(),
  purpose text not null check (purpose in ('bootstrap','probe','dispatch')),
  expires_at timestamptz not null
);

create function lamthem.push_job_allowed(p_job uuid,p_kind text,p_requester uuid,p_worker uuid)
returns boolean language sql stable set search_path = '' as $$
  select (
    not exists(select from lamthem.payment_recipe_jobs where job_id=p_job)
    and not exists(select from lamthem.review_recipe_jobs where job_id=p_job)
  ) or (
    p_kind in ('received','accepted','worker_accepted','filled','message')
    and p_requester<>p_worker
    and exists (select from lamthem.push_pilot_trials where job_id=p_job)
    and (select count(*) from lamthem.push_pilot_accounts where user_id in (p_requester,p_worker))=2
  );
$$;

-- Deliberately narrower than an arbitrary HTTPS URL. Keep the Edge check in sync.
create function lamthem.push_endpoint_allowed(p_url text)
returns boolean language sql immutable strict set search_path = '' as $$
  select char_length(p_url) <= 2048 and p_url collate "C" ~
    '^https://(fcm\.googleapis\.com/fcm/send/|updates\.push\.services\.mozilla\.com/wpush/v2/|[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.push\.apple\.com/)[A-Za-z0-9_:-]{8,}$';
$$;

create table lamthem.push_devices (
  binding uuid primary key,
  installation uuid not null,
  owner uuid not null references lamthem.profiles(user_id) on delete cascade,
  session_id uuid not null,
  public_key text not null,
  revocation_hash bytea not null,
  label text not null check (label in ('iPhone','iPad','Android','Trình duyệt')),
  endpoint text check (lamthem.push_endpoint_allowed(endpoint)),
  p256dh text check (p256dh ~ '^B[A-Za-z0-9_-]{86}$'),
  auth_key text check (auth_key ~ '^[A-Za-z0-9_-]{22}$'),
  enrolled_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz,
  disabled_at timestamptz,
  disabled_reason text check (disabled_reason in ('revoked','invalid','rotated')),
  check ((disabled_at is null) = (num_nonnulls(endpoint,p256dh,auth_key) = 3)),
  check ((disabled_at is null) = (disabled_reason is null))
);
create unique index lamthem_push_installation_active on lamthem.push_devices(installation) where disabled_at is null;
create unique index lamthem_push_endpoint_active on lamthem.push_devices(endpoint) where disabled_at is null;
create index lamthem_push_enrollment_rate on lamthem.push_devices(owner,enrolled_at desc);
create index lamthem_push_device_owner on lamthem.push_devices(owner,binding) where disabled_at is null;

create table lamthem.push_deliveries (
  id uuid primary key default gen_random_uuid(),
  binding uuid not null references lamthem.push_devices(binding) on delete cascade,
  invitation_id uuid not null references lamthem.invitations(id) on delete cascade,
  kind text not null,
  source_id bigint not null default 0,
  last_message_id bigint not null default 0,
  occurred_at timestamptz not null,
  valid_until timestamptz not null,
  next_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','leased','accepted','failed','obsolete')),
  lease uuid,
  attempts smallint not null default 0 check (attempts between 0 and 3),
  attempted_at timestamptz,
  finished_at timestamptz,
  result_code text check (char_length(result_code) <= 24),
  provider_ms integer check (provider_ms between 0 and 60000),
  opened_at timestamptz,
  unique(binding,invitation_id,kind,source_id),
  check (valid_until > occurred_at),
  check ((status='leased')=(lease is not null))
);
create index lamthem_push_due on lamthem.push_deliveries(next_at,id) where status in ('pending','leased');
create index lamthem_push_metrics_date on lamthem.push_deliveries(occurred_at);

alter table lamthem.push_pilot_accounts enable row level security;
alter table lamthem.push_pilot_accounts force row level security;
alter table lamthem.push_pilot_trials enable row level security;
alter table lamthem.push_pilot_trials force row level security;
alter table lamthem.push_dispatch_tickets enable row level security;
alter table lamthem.push_dispatch_tickets force row level security;
revoke all on lamthem.push_pilot_accounts,lamthem.push_pilot_trials,lamthem.push_dispatch_tickets
  from public,anon,authenticated,service_role;

alter table lamthem.push_settings enable row level security;
alter table lamthem.push_settings force row level security;
alter table lamthem.push_devices enable row level security;
alter table lamthem.push_devices force row level security;
alter table lamthem.push_deliveries enable row level security;
alter table lamthem.push_deliveries force row level security;
revoke all on lamthem.push_settings,lamthem.push_devices,lamthem.push_deliveries from public,anon,authenticated,service_role;

create function lamthem.push_session(p_owner uuid)
returns uuid language plpgsql stable set search_path = '' as $$
declare
  sid uuid := nullif(auth.jwt()->>'session_id','')::uuid;
begin
  if not exists (select from auth.sessions s where s.id=sid and s.user_id=p_owner and (s.not_after is null or s.not_after>statement_timestamp())) then
    raise exception 'LAMTHEM_PUSH_SESSION' using errcode='42501';
  end if;
  return sid;
end;
$$;

create function lamthem.push_disable(p_binding uuid,p_reason text)
returns void language sql set search_path = '' as $$
  update lamthem.push_devices set disabled_at=clock_timestamp(),disabled_reason=p_reason,
    endpoint=null,p256dh=null,auth_key=null
  where binding=p_binding and disabled_at is null;
$$;

create function public.lamthem_push_devices(p_remove uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(auth.uid());
begin
  perform lamthem.push_session(actor);
  if p_remove is not null then
    perform lamthem.push_disable(d.binding,'revoked') from lamthem.push_devices d
    where d.binding=p_remove and d.owner=actor and d.disabled_at is null;
  end if;
  return (select jsonb_build_object('key',case when cfg.enabled and exists(select from lamthem.push_pilot_accounts where user_id=actor) then cfg.public_key end,
    'devices',coalesce((
      select jsonb_agg(jsonb_build_object('binding',d.binding,'label',d.label,'enrolled_at',d.enrolled_at)
        order by d.enrolled_at,d.binding) from lamthem.push_devices d join auth.sessions s on s.id=d.session_id
      where d.owner=actor and s.user_id=actor and (s.not_after is null or s.not_after>statement_timestamp()) and d.disabled_at is null and d.public_key=cfg.public_key
        and (d.expires_at is null or d.expires_at>statement_timestamp())
    ),'[]'::jsonb)) from lamthem.push_settings cfg where singleton);
end;
$$;

create function public.lamthem_push_enroll(p_binding uuid,p_installation uuid,p_revoker uuid,p_public_key text,
  p_endpoint text,p_p256dh text,p_auth text,p_expires timestamptz,p_label text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(auth.uid());
  sid uuid := lamthem.push_session(actor);
  proof bytea := sha256(convert_to(p_revoker::text,'UTF8'));
begin
  if num_nonnulls(p_binding,p_installation,p_revoker,p_public_key,p_endpoint,p_p256dh,p_auth,p_label)<>8
    or not lamthem.push_endpoint_allowed(p_endpoint)
    or p_p256dh !~ '^B[A-Za-z0-9_-]{86}$' or p_auth !~ '^[A-Za-z0-9_-]{22}$'
    or (p_expires is not null and p_expires<=statement_timestamp())
    or not exists (select from lamthem.push_settings where singleton and enabled and public_key=p_public_key) then
    raise exception 'LAMTHEM_PUSH_CONFIGURATION' using errcode='22023';
  end if;
  if not exists(select from lamthem.push_pilot_accounts where user_id=actor) then
    raise exception 'LAMTHEM_PUSH_PILOT_ONLY' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('lamthem-push:'||actor,0));
  if exists(select from lamthem.push_devices where binding=p_binding and owner=actor and session_id=sid
    and installation=p_installation and revocation_hash=proof and endpoint=p_endpoint and public_key=p_public_key
    and p256dh=p_p256dh and auth_key=p_auth and disabled_at is null) then
    update lamthem.push_devices set expires_at=p_expires where binding=p_binding;
    return p_binding;
  end if;
  if (select count(*) from lamthem.push_devices d join auth.sessions s on s.id=d.session_id
    where d.owner=actor and s.user_id=actor and (s.not_after is null or s.not_after>statement_timestamp()) and d.disabled_at is null and d.public_key=p_public_key
      and (d.expires_at is null or d.expires_at>statement_timestamp()))>=10 then
    raise exception 'LAMTHEM_PUSH_DEVICE_LIMIT' using errcode='22023';
  end if;
  if (select count(*) from lamthem.push_devices where owner=actor and enrolled_at>=statement_timestamp()-interval '24 hours')>=30 then
    raise exception 'LAMTHEM_PUSH_ENROLLMENT_LIMIT' using errcode='22023';
  end if;
  insert into lamthem.push_devices(binding,installation,owner,session_id,public_key,revocation_hash,label,
    endpoint,p256dh,auth_key,expires_at)
  values(p_binding,p_installation,actor,sid,p_public_key,proof,p_label,p_endpoint,p_p256dh,p_auth,p_expires);
  return p_binding;
end;
$$;

-- A high-entropy capability can only turn off its own binding. The result is void
-- whether the binding exists or not, including after a local offline sign-out.
create function public.lamthem_push_revoke(p_binding uuid,p_revoker uuid)
returns void language sql security definer set search_path = '' as $$
  select lamthem.push_disable(d.binding,'revoked') from lamthem.push_devices d
  where d.binding=p_binding and d.disabled_at is null
    and d.revocation_hash=sha256(convert_to(p_revoker::text,'UTF8'));
$$;

create function lamthem.push_enqueue(p_recipient uuid,p_invitation uuid,p_kind text,p_source bigint,
  p_at timestamptz,p_until timestamptz,p_not_before timestamptz,p_last_message bigint default 0)
returns void language sql set search_path = '' as $$
  insert into lamthem.push_deliveries(binding,invitation_id,kind,source_id,last_message_id,occurred_at,valid_until,next_at)
  select d.binding,p_invitation,p_kind,p_source,p_last_message,p_at,p_until,p_not_before
  from lamthem.push_devices d join lamthem.push_settings cfg on cfg.singleton and cfg.enabled
    and d.public_key=cfg.public_key
  join lamthem.push_pilot_accounts pilot on pilot.user_id=d.owner
  where d.owner=p_recipient and d.disabled_at is null and d.enrolled_at<=p_at
    and (d.expires_at is null or d.expires_at>p_not_before) and p_until>greatest(p_at,p_not_before)
    and exists (select from lamthem.invitations i join lamthem.jobs j on j.id=i.job_id
      where i.id=p_invitation and p_recipient in (i.worker_id,j.requester_id)
        and lamthem.push_job_allowed(j.id,p_kind,j.requester_id,i.worker_id))
  on conflict(binding,invitation_id,kind,source_id) do update
    set next_at=least(lamthem.push_deliveries.next_at,excluded.next_at),
        valid_until=excluded.valid_until,last_message_id=greatest(lamthem.push_deliveries.last_message_id,excluded.last_message_id)
    where lamthem.push_deliveries.status='pending' and lamthem.push_deliveries.attempts=0;
$$;

create function lamthem.push_from_event()
returns trigger language plpgsql set search_path = '' as $$
declare
  expiry timestamptz;
  rec uuid;
  review record;
begin
  if not exists(select from lamthem.push_settings where singleton and enabled) then return null; end if;
  if tg_table_name='invitation_events' then
    if new.kind not in ('received','accepted','worker_accepted','unavailable','filled','worker_cancelled',
      'worker_departed','worker_arrived','worker_reported','payment_declared','payment_received',
      'payment_reported','payment_reported_by_requester','work_disputed','interruption_reported','interruption_disputed') then
      return null;
    end if;
    expiry := new.happened_at + case when new.kind in ('worker_departed','worker_arrived') then interval '30 minutes'
      when new.kind='received' then interval '6 hours' else interval '24 hours' end;
    if new.kind='received' then
      expiry := least(expiry,(select expires_at from lamthem.invitations where id=new.invitation_id));
    end if;
    perform lamthem.push_enqueue(new.recipient_id,new.invitation_id,new.kind,new.id,new.happened_at,expiry,new.happened_at);
  elsif tg_table_name='mission_reminders' then
    perform lamthem.push_enqueue(new.recipient_id,new.invitation_id,new.kind,0,new.published_at,new.relevant_until,new.published_at);
  elsif tg_table_name='chat_messages' then
    select case new.sender_id when t.requester_id then t.worker_id when t.worker_id then t.requester_id end into rec
    from lamthem.chat_threads t where t.invitation_id=new.invitation_id;
    -- At most one system notification per conversation, recipient and 30-second window.
    perform lamthem.push_enqueue(rec,new.invitation_id,'message',floor(extract(epoch from new.created_at)/30)::bigint,
      new.created_at,new.created_at+interval '24 hours',new.created_at,new.id);
  else
    select * into review from lamthem.review_assignments where invitation_id=new.invitation_id and not is_recipe;
    if tg_table_name='recruitment_assignments' and review.opened_at is not null then
      perform lamthem.push_enqueue(person,new.invitation_id,'review_open',0,review.opened_at,review.deadline,review.opened_at)
        from unnest(array[review.worker_id,review.requester_id]) person;
    elsif tg_table_name='reviews' and review.opened_at is not null then
      -- A second review can publish the first one early. The existing trigger
      -- and view decide the time. Send only to the author being evaluated.
      select case new.author_id when review.requester_id then review.worker_id else review.requester_id end into rec;
      perform lamthem.push_enqueue(rec,new.invitation_id,'review_published',0,new.submitted_at,
        new.publish_at+interval '24 hours',new.publish_at);
    end if;
  end if;
  return null;
exception when others then
  -- Keep the source transaction available. Log a code only, never endpoints,
  -- message content, identifiers or secrets.
  raise log 'LAMTHEM_PUSH_ENQUEUE % %',tg_table_name,sqlstate;
  return null;
end;
$$;

create trigger lamthem_push_invitation after insert on lamthem.invitation_events
for each row execute function lamthem.push_from_event();
create trigger lamthem_push_reminder after update of published_at on lamthem.mission_reminders
for each row when (old.published_at is null and new.published_at is not null) execute function lamthem.push_from_event();
create trigger lamthem_push_chat after insert on lamthem.chat_messages
for each row execute function lamthem.push_from_event();
create trigger lamthem_push_review_open after update of work_confirmed_at,interruption_resolved_at on lamthem.recruitment_assignments
for each row when (new.work_confirmed_at is distinct from old.work_confirmed_at or new.interruption_resolved_at is distinct from old.interruption_resolved_at)
execute function lamthem.push_from_event();
create trigger lamthem_push_review_publication after insert or update of publish_at on lamthem.reviews
for each row execute function lamthem.push_from_event();

create function lamthem.push_relevant(p_delivery lamthem.push_deliveries,p_device lamthem.push_devices,p_now timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select coalesce((
    select case
      when p_delivery.kind='received' then j.state='confirmed' and i.state='open' and i.expires_at>p_now
      when p_delivery.kind in ('mission_24h','presence_2h','presence_1h','presence_30m') then
        j.state='confirmed' and i.state='accepted' and a.cancelled_at is null
        and a.interruption_at is null and a.departed_at is null and a.arrived_at is null
        and (p_delivery.kind='mission_24h' or a.reconfirmed_at is null)
        and exists (select from lamthem.mission_reminders m where m.invitation_id=i.id
          and m.kind=p_delivery.kind and m.recipient_id=p_device.owner and m.published_at is not null
          and p_now<m.relevant_until and lamthem.has_first_reservation(j.id,i.worker_id,m.first_start))
      when p_delivery.kind='message' then
        (select reason='open' from lamthem.chat_status(i.id,p_now)) and not exists (
          select from lamthem.chat_reads r where r.invitation_id=i.id and r.user_id=p_device.owner and r.last_read_id>=p_delivery.last_message_id)
      when p_delivery.kind='review_open' then exists (
        select from lamthem.review_assignments r where r.invitation_id=i.id and not r.is_recipe
          and r.opened_at<=p_now and p_now<r.deadline and not r.pending_resolution
          and not exists(select from lamthem.reviews v where v.invitation_id=i.id and v.author_id=p_device.owner))
      when p_delivery.kind='review_published' then exists (
        select from lamthem.reviews r where r.invitation_id=i.id and not r.is_recipe
          and r.subject_id=p_device.owner and r.publish_at<=p_now)
      when p_delivery.kind='worker_departed' then a.cancelled_at is null and a.arrived_at is null and a.interruption_at is null
      when p_delivery.kind='filled' then j.state='confirmed' and (select count(*) from lamthem.invitations filled
        join lamthem.recruitment_assignments x on x.invitation_id=filled.id
        where filled.job_id=j.id and filled.state='accepted' and x.cancelled_at is null)>=j.headcount
      when p_delivery.kind='worker_reported' then a.cancelled_at is null and a.work_confirmed_at is null and a.work_disputed_at is null
      when p_delivery.kind='payment_declared' then not exists (
        select from lamthem.payments p where p.invitation_id=i.id and (p.received_at is not null or p.issue_at is not null))
      when p_delivery.kind in ('accepted','worker_accepted','worker_arrived') then
        j.state='confirmed' and i.state='accepted' and a.cancelled_at is null
      else true end
    from lamthem.invitations i join lamthem.jobs j on j.id=i.job_id
      left join lamthem.recruitment_assignments a on a.invitation_id=i.id
    where i.id=p_delivery.invitation_id and p_device.owner in (i.worker_id,j.requester_id)
      and exists(select from lamthem.push_pilot_accounts where user_id=p_device.owner)
      and lamthem.push_job_allowed(j.id,p_delivery.kind,j.requester_id,i.worker_id)
  ),false);
$$;

create function public.lamthem_push_claim(p_public_key text,p_limit integer default 50)
returns jsonb language sql security definer set search_path = '' as $$
  with settings as (
    select 1 from lamthem.push_settings where singleton and enabled and public_key=p_public_key
  ), ready as materialized (
    select y.* from lamthem.push_deliveries y,settings
    where y.status in ('pending','leased') and y.next_at<=statement_timestamp()
    order by y.next_at,y.id limit least(100,greatest(1,p_limit)) for update of y skip locked
  ), checked as (
    select r.id,coalesce(r.attempts<3 and r.valid_until>statement_timestamp()
      and d.disabled_at is null and d.public_key=p_public_key and s.id is not null
      and (d.expires_at is null or d.expires_at>statement_timestamp())
      and lamthem.push_relevant(y,d,statement_timestamp()),false) as live
    from ready r join lamthem.push_deliveries y on y.id=r.id
    join lamthem.push_devices d on d.binding=r.binding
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
    'valid_until',y.valid_until,'attempt',y.attempts,'endpoint',d.endpoint,'p256dh',d.p256dh,'auth',d.auth_key))
    filter(where y.status='leased'),'[]'::jsonb)
  from claimed y join lamthem.push_devices d on d.binding=y.binding;
$$;

create function public.lamthem_push_finish(p_results jsonb)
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
      result_code=r.code,provider_ms=r.ms
    from jsonb_to_recordset(p_results) r(id uuid,lease uuid,outcome text,code text,ms integer,delay integer)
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

create function public.lamthem_push_open(p_ref uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := lamthem.recruitment_actor(auth.uid()); destination jsonb;
begin
  perform lamthem.push_session(actor);
  select case
    when y.kind='message' then jsonb_build_object('kind','chat','id',y.invitation_id)
    when y.kind in ('review_open','review_published') then jsonb_build_object('kind','review','id',y.invitation_id)
    when i.worker_id=actor then jsonb_build_object('kind','invitation','id',i.id)
    else jsonb_build_object('kind','recruitment','id',j.id) end into destination
  from lamthem.push_deliveries y join lamthem.push_devices d on d.binding=y.binding
  join lamthem.invitations i on i.id=y.invitation_id join lamthem.jobs j on j.id=i.job_id
  where y.id=p_ref and y.attempts>0 and d.owner=actor and actor in (i.worker_id,j.requester_id)
    and exists(select from lamthem.push_pilot_accounts where user_id=actor)
    and y.occurred_at>statement_timestamp()-interval '7 days';
  if destination is not null then
    update lamthem.push_deliveries set opened_at=statement_timestamp() where id=p_ref and opened_at is null;
  end if;
  return destination;
end;
$$;

create function public.lamthem_push_admin(p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform lamthem.admin_actor('costs');
  if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then
    raise exception 'LAMTHEM_PUSH_PERIOD' using errcode='22023';
  end if;
  return (select jsonb_build_object(
    'enabled',(select enabled from lamthem.push_settings where singleton),
    'active',(select count(*) from lamthem.push_devices d join auth.sessions s on s.id=d.session_id and s.user_id=d.owner and (s.not_after is null or s.not_after>statement_timestamp())
      join lamthem.push_settings c on c.singleton and c.public_key=d.public_key
      join lamthem.push_pilot_accounts pilot on pilot.user_id=d.owner
      where d.disabled_at is null and (d.expires_at is null or d.expires_at>statement_timestamp())),
    'attempts',coalesce(sum(attempts),0),'attempted_deliveries',count(*) filter(where attempts>0),
    'accepted',count(*) filter(where status='accepted'),'failed',count(*) filter(where status='failed'),
    'expired_devices',(select count(*) from lamthem.push_devices d where
      coalesce(d.disabled_at,d.expires_at)<(p_to+1)::timestamp at time zone 'Asia/Ho_Chi_Minh'
      and coalesce(d.disabled_at,d.expires_at)>=p_from::timestamp at time zone 'Asia/Ho_Chi_Minh'
      and (d.disabled_reason='invalid' or (d.disabled_at is null and d.expires_at<=statement_timestamp()))),
    'retries',coalesce(sum(greatest(0,attempts-1)),0),'opened',count(*) filter(where opened_at is not null),
    'provider_ms',round(avg(provider_ms))) from lamthem.push_deliveries
    where occurred_at>=p_from::timestamp at time zone 'Asia/Ho_Chi_Minh'
      and occurred_at<(p_to+1)::timestamp at time zone 'Asia/Ho_Chi_Minh');
end;
$$;

revoke all on function lamthem.push_job_allowed(uuid,text,uuid,uuid),lamthem.push_endpoint_allowed(text),lamthem.push_session(uuid),lamthem.push_disable(uuid,text),
  lamthem.push_enqueue(uuid,uuid,text,bigint,timestamptz,timestamptz,timestamptz,bigint),lamthem.push_from_event(),
  lamthem.push_relevant(lamthem.push_deliveries,lamthem.push_devices,timestamptz)
  from public,anon,authenticated,service_role;
revoke all on function public.lamthem_push_devices(uuid),public.lamthem_push_enroll(uuid,uuid,uuid,text,text,text,text,timestamptz,text),
  public.lamthem_push_revoke(uuid,uuid),public.lamthem_push_claim(text,integer),public.lamthem_push_finish(jsonb),
  public.lamthem_push_open(uuid),public.lamthem_push_admin(date,date) from public,anon,authenticated,service_role;
grant execute on function public.lamthem_push_devices(uuid),public.lamthem_push_enroll(uuid,uuid,uuid,text,text,text,text,timestamptz,text),
  public.lamthem_push_open(uuid),public.lamthem_push_admin(date,date) to authenticated;
grant execute on function public.lamthem_push_revoke(uuid,uuid) to anon,authenticated;
grant execute on function public.lamthem_push_claim(text,integer),public.lamthem_push_finish(jsonb) to service_role;

-- The network queue contains a one-use signature, never a reusable credential.
create function public.lamthem_push_runtime(p_ticket uuid,p_signature text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  secret text;
  mode text;
  private_key text;
  public_key text;
begin
  if p_ticket is null or p_signature is null or p_signature !~ '^[a-f0-9]{64}$' then return null; end if;
  if not exists(select from lamthem.push_dispatch_tickets where id=p_ticket and expires_at>clock_timestamp()) then return null; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name='lamthem_push_dispatch_key';
  if secret is null or secret !~ '^[a-f0-9]{64}$'
    or extensions.digest(decode(p_signature,'hex'),'sha256') <> extensions.digest(
      extensions.hmac(convert_to('lamthem-web-push/v1/'||p_ticket::text,'UTF8'),decode(secret,'hex'),'sha256'),'sha256') then
    return null;
  end if;
  delete from lamthem.push_dispatch_tickets where id=p_ticket and expires_at>clock_timestamp() returning purpose into mode;
  if mode is null then return null; end if;
  select s.public_key into public_key from lamthem.push_settings s where singleton;
  select decrypted_secret into private_key from vault.decrypted_secrets where name='lamthem_push_vapid_private';
  return jsonb_build_object('purpose',mode,'publicKey',public_key,'privateKey',private_key);
end;
$$;

create function public.lamthem_push_store_vapid(p_public text,p_private text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_public is null or p_private is null or p_public !~ '^B[A-Za-z0-9_-]{86}$'
    or p_private !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'LAMTHEM_PUSH_INVALID_KEYS';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('lamthem-push-vapid',0));
  if exists(select from vault.secrets where name='lamthem_push_vapid_private')
    or exists(select from lamthem.push_settings where singleton and public_key is not null) then
    return false;
  end if;
  perform vault.create_secret(p_private,'lamthem_push_vapid_private','Lam Them phase 15, private VAPID');
  update lamthem.push_settings set public_key=p_public where singleton;
  return true;
end;
$$;
revoke all on function public.lamthem_push_runtime(uuid,text),public.lamthem_push_store_vapid(text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.lamthem_push_runtime(uuid,text),public.lamthem_push_store_vapid(text,text) to service_role;

create or replace function lamthem.push_submit(purpose text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  dispatch_key text;
  project_url text;
  ticket uuid;
  signature text;
begin
  if purpose is null or purpose not in ('bootstrap','probe','dispatch') then return null; end if;
  if purpose='dispatch' and (
    not exists (select from lamthem.push_settings where singleton and enabled)
    or not exists (select from lamthem.push_deliveries where status in ('pending','leased') and next_at<=statement_timestamp())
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
create or replace function lamthem.push_wake()
returns bigint language sql security definer set search_path = '' as $$
  select lamthem.push_submit('dispatch');
$$;
revoke all on function lamthem.push_submit(text),lamthem.push_wake() from public,anon,authenticated,service_role;

commit;
