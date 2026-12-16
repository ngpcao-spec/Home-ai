begin;

set local lock_timeout = '250ms';

create table lamthem.invitation_recruitments (
  job_id uuid primary key,
  job_revision integer not null,
  terms jsonb not null,
  stopped_at timestamptz
);

create table lamthem.invitation_waves (
  job_id uuid not null references lamthem.invitation_recruitments(job_id),
  request_key uuid not null,
  payload_hash bytea not null,
  receipt jsonb not null,
  primary key (job_id, request_key)
);

create table lamthem.invitations (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null,
  wave_key uuid not null,
  worker_id uuid not null,
  radius text not null check (radius in ('1000','3000','5000','10000','15000','20000','nha_trang')),
  distance_m integer not null check (distance_m >= 0),
  state text not null default 'open' check (state in ('open','accepted','refused','closed')),
  sent_at timestamptz not null,
  expires_at timestamptz not null check (expires_at > sent_at),
  decided_at timestamptz,
  check ((state = 'open') = (decided_at is null)),
  unique (job_id, worker_id),
  foreign key (job_id, wave_key) references lamthem.invitation_waves(job_id, request_key)
);

create index lamthem_invitation_worker_idx on lamthem.invitations (worker_id, sent_at desc, id desc);
create index lamthem_invitation_open_idx on lamthem.invitations (job_id, expires_at) where state = 'open';

create table lamthem.recruitment_assignments (
  invitation_id uuid primary key references lamthem.invitations(id),
  confirmed_at timestamptz not null
);

create table lamthem.invitation_events (
  id bigint generated always as identity primary key,
  recipient_id uuid not null,
  invitation_id uuid not null references lamthem.invitations(id),
  kind text not null check (kind in ('received','accepted','worker_accepted','worker_refused','unavailable','filled')),
  happened_at timestamptz not null,
  unique (invitation_id, kind)
);

create index lamthem_invitation_events_recipient_idx on lamthem.invitation_events (recipient_id, id desc);

alter table lamthem.invitation_recruitments enable row level security;
alter table lamthem.invitation_recruitments force row level security;
alter table lamthem.invitation_waves enable row level security;
alter table lamthem.invitation_waves force row level security;
alter table lamthem.invitations enable row level security;
alter table lamthem.invitations force row level security;
alter table lamthem.recruitment_assignments enable row level security;
alter table lamthem.recruitment_assignments force row level security;
alter table lamthem.invitation_events enable row level security;
alter table lamthem.invitation_events force row level security;

-- All reads go through whitelisted, participant-scoped RPCs. Direct access is deny by default.
revoke all on lamthem.invitation_recruitments, lamthem.invitation_waves, lamthem.invitations,
  lamthem.recruitment_assignments, lamthem.invitation_events from public, anon, authenticated, service_role;
revoke all on sequence lamthem.invitation_events_id_seq from public, anon, authenticated, service_role;

create function lamthem.invitation_state(p_state text, p_expires timestamptz, p_now timestamptz)
returns text language sql immutable set search_path = '' as $$
  select case when p_state = 'open' and p_expires <= p_now then 'expired' else p_state end;
$$;

create function lamthem.invitation_deadline(p_first timestamptz, p_now timestamptz)
returns timestamptz language sql immutable set search_path = '' as $$
  select least(p_first, p_now + case
    when p_first - p_now < interval '1 hour' then interval '1 minute'
    when p_first - p_now <= interval '6 hours' then interval '3 minutes'
    when p_first - p_now <= interval '24 hours' then interval '10 minutes'
    else interval '30 minutes' end);
$$;

-- Exact terms are kept in the private schema. Only the accepted assignment can read the address.
create function lamthem.invitation_terms(p_job uuid)
returns jsonb language sql stable set search_path = '' set timezone = 'UTC' as $$
  select jsonb_build_object('activity',a.name_vi,'headcount',j.headcount,'pay_type',j.pay_type,'pay_vnd',j.pay_vnd,
    'area',l.area,'address',l.address_snapshot,'requirements',j.requirements->>'text','notes',j.notes,
    'slots',s.slots,'days',s.days,'first_start',s.first_start,
    'individual_vnd',case when j.pay_type = 'fixed' then j.pay_vnd else round(j.pay_vnd * s.seconds / 3600) end,
    'budget_vnd',j.headcount * case when j.pay_type = 'fixed' then j.pay_vnd else round(j.pay_vnd * s.seconds / 3600) end)
  from lamthem.jobs j join lamthem.activities a on a.id = j.activity_id
  join lamthem.job_locations l on l.job_id = j.id
  cross join lateral (
    select jsonb_agg(jsonb_build_object('start',starts_at,'end',ends_at) order by starts_at) as slots,
      count(distinct (starts_at at time zone 'Asia/Ho_Chi_Minh')::date) as days,
      min(starts_at) as first_start, sum(extract(epoch from ends_at - starts_at)) as seconds
    from lamthem.job_slots where job_id = j.id
  ) s where j.id = p_job;
$$;

create function lamthem.invitation_preview_text(p_value text, p_address text)
returns text language sql immutable set search_path = '' as $$
  select case
    when nullif(trim(p_address),'') is not null and strpos(lower(p_value),lower(trim(p_address))) > 0 then ''
    else trim(regexp_replace(p_value,
      '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}|\+?[0-9]([ .()-]*[0-9]){8,14}', '…', 'gi'))
    end;
$$;

create function lamthem.close_invitations(p_job uuid, p_now timestamptz)
returns void language sql set search_path = '' as $$
  with closed as (
    update lamthem.invitations
      set state = 'closed', decided_at = p_now
    where job_id = p_job and state = 'open' and expires_at > p_now
    returning id, worker_id
  )
  insert into lamthem.invitation_events(recipient_id,invitation_id,kind,happened_at)
    select worker_id,id,'unavailable',p_now from closed;
$$;

create function lamthem.invitation_wave(p_owner uuid, p_job_id uuid, p_mode text, p_radius text, p_expand boolean,
  p_selected text[], p_expected text[], p_key uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  job lamthem.jobs%rowtype;
  prior lamthem.invitation_waves%rowtype;
  now_at timestamptz;
  deadline timestamptz;
  snapshot jsonb;
  current_terms jsonb;
  wave jsonb;
  chosen text[];
  remaining integer;
  payload bytea;
  receipt jsonb;
  response jsonb := jsonb_build_object('owner', actor);
begin
  if p_mode is null or p_mode not in ('auto','manual','favorites')
    or p_radius is null or p_radius not in ('1000','3000','5000','10000','15000','20000','nha_trang')
    or p_expand is null or (p_expand and p_mode <> 'favorites') or p_selected is null
    or (p_mode = 'auto' and cardinality(p_selected) <> 0)
    or (p_mode <> 'auto' and cardinality(p_selected) = 0)
    or (p_key is null) <> (p_expected is null)
    or exists(select from unnest(p_selected || coalesce(p_expected,'{}'::text[])) k where k is null or k !~ '^[a-f0-9]{64}$')
    or cardinality(p_selected) <> (select count(distinct k) from unnest(p_selected) k) then
    raise exception using errcode = '22023', message = 'LAMTHEM_INVALID_WAVE';
  end if;
  select * into job from lamthem.jobs where id = p_job_id and requester_id = actor for no key update;
  if not found then raise exception 'LAMTHEM_INVITATION_DENIED' using errcode = '42501'; end if;

  if p_key is not null then
    payload := sha256(convert_to(jsonb_build_array(p_mode,p_radius,p_expand,p_selected,p_expected)::text,'UTF8'));
    select * into prior from lamthem.invitation_waves where job_id = p_job_id and request_key = p_key;
    if found then
      if prior.payload_hash is distinct from payload then
        raise exception 'LAMTHEM_WAVE_KEY_CONFLICT' using errcode = '40001';
      end if;
      return response || prior.receipt;
    end if;
  end if;

  now_at := clock_timestamp();
  if exists (select from lamthem.invitation_recruitments where job_id = p_job_id and stopped_at is not null) then
    return response || jsonb_build_object('status','stopped');
  end if;
  if exists (select from lamthem.invitations where job_id = p_job_id and state = 'open' and expires_at > now_at) then
    return response || jsonb_build_object('status','wave_open');
  end if;

  snapshot := lamthem.match_snapshot(actor,p_job_id,p_radius,p_mode,p_expand,now_at);
  if snapshot->>'status' <> 'ok' then
    return response || jsonb_build_object('status',snapshot->>'status');
  end if;
  remaining := (snapshot->>'remaining')::integer;
  if remaining = 0 then return response || jsonb_build_object('status','full'); end if;

  -- Resolve opaque candidate keys inside the database, preserving the Phase 6 rank.
  with eligible as materialized (
    select c.value, c.rank, w.worker_id
    from lamthem.worker_activities w
    join jsonb_array_elements(snapshot->'candidates') with ordinality c(value,rank)
      on lamthem.match_candidate_key(p_job_id,w.worker_id) = c.value->>'id'
    where w.activity_id = job.activity_id and w.active and w.worker_id <> actor
      and not exists(select from lamthem.invitations i where i.job_id = p_job_id and i.worker_id = w.worker_id)
  ), selected as (
    select e.* from eligible e
    where p_mode = 'auto' or e.value->>'id' = any(p_selected)
    order by (e.rank = (select min(rank) from eligible where value->>'rating' is null)) desc nulls last, e.rank
    limit case when p_mode = 'auto' then 2::bigint * remaining end
  )
  select coalesce(jsonb_agg(jsonb_build_object('worker',worker_id,'distance_m',(value->>'distance_m')::int) order by rank),'[]'),
    coalesce(array_agg(value->>'id' order by rank),'{}')
  into wave, chosen from selected;

  if (p_mode <> 'auto' and cardinality(chosen) <> cardinality(p_selected))
    or (p_key is not null and chosen is distinct from p_expected) then
    return response || jsonb_build_object('status','selection_changed','candidates',to_jsonb(chosen));
  end if;
  if cardinality(chosen) = 0 then return response || jsonb_build_object('status','empty'); end if;

  current_terms := lamthem.invitation_terms(p_job_id);
  deadline := lamthem.invitation_deadline((current_terms->>'first_start')::timestamptz, now_at);
  receipt := jsonb_build_object('count',cardinality(chosen),'candidates',to_jsonb(chosen),
    'remaining',remaining,'expires_at',deadline,'status',case when p_key is null then 'ready' else 'sent' end);
  if p_key is null then return response || receipt; end if;

  insert into lamthem.invitation_recruitments(job_id,job_revision,terms) values (p_job_id,job.version,current_terms)
    on conflict (job_id) do nothing;
  if not exists (select from lamthem.invitation_recruitments r where r.job_id = p_job_id
    and r.job_revision = job.version and r.terms = current_terms) then
    return response || jsonb_build_object('status','terms_changed');
  end if;
  insert into lamthem.invitation_waves(job_id,request_key,payload_hash,receipt) values (p_job_id,p_key,payload,receipt);
  with sent as (
    insert into lamthem.invitations(job_id,wave_key,worker_id,radius,distance_m,sent_at,expires_at)
      select p_job_id,p_key,s.worker,p_radius,s.distance_m,now_at,deadline
      from jsonb_to_recordset(wave) s(worker uuid,distance_m integer)
    returning id, worker_id
  )
  insert into lamthem.invitation_events(recipient_id,invitation_id,kind,happened_at)
    select worker_id,id,'received',now_at from sent;
  return response || receipt;
end;
$$;

create function lamthem.respond_invitation(p_owner uuid, p_invitation uuid, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  offer lamthem.invitations%rowtype;
  job lamthem.jobs%rowtype;
  frozen lamthem.invitation_recruitments%rowtype;
  now_at timestamptz;
  snapshot jsonb;
  occupied integer;
  response jsonb := jsonb_build_object('owner',actor);
begin
  if p_accept is null then raise exception 'LAMTHEM_INVALID_RESPONSE' using errcode = '22023'; end if;
  select job_id into offer.job_id from lamthem.invitations where id = p_invitation and worker_id = actor;
  if not found then raise exception 'LAMTHEM_INVITATION_DENIED' using errcode = '42501'; end if;

  -- Every mutation locks the request first. Acceptances for different requests
  -- then serialize on the worker; this lock also coordinates Phase 4 schedule writes.
  select * into job from lamthem.jobs where id = offer.job_id for no key update;
  if p_accept then perform 1 from lamthem.profiles where user_id = actor for no key update; end if;
  select * into offer from lamthem.invitations where id = p_invitation and worker_id = actor for update;
  now_at := clock_timestamp();

  if offer.state in ('accepted','refused') then return response || jsonb_build_object('status',offer.state); end if;
  select count(distinct worker_id) into occupied from lamthem.match_bookings where job_id = job.id;
  if occupied >= job.headcount then return response || jsonb_build_object('status','full'); end if;
  if lamthem.invitation_state(offer.state,offer.expires_at,now_at) = 'expired' then
    return response || jsonb_build_object('status','expired');
  end if;
  if offer.state <> 'open' then return response || jsonb_build_object('status','closed'); end if;
  if not p_accept then
    update lamthem.invitations set state = 'refused', decided_at = now_at where id = p_invitation;
    insert into lamthem.invitation_events(recipient_id,invitation_id,kind,happened_at)
      values (job.requester_id,p_invitation,'worker_refused',now_at);
    return response || jsonb_build_object('status','refused');
  end if;

  select * into frozen from lamthem.invitation_recruitments where job_id = job.id;
  if job.state <> 'confirmed' or job.version <> frozen.job_revision or frozen.stopped_at is not null
    or lamthem.invitation_terms(job.id) is distinct from frozen.terms then
    return response || jsonb_build_object('status','terms_changed');
  end if;
  if exists (
    select from lamthem.job_slots s join lamthem.match_bookings b
      on b.worker_id = actor and b.starts_at < s.ends_at and b.ends_at > s.starts_at where s.job_id = job.id
  ) then return response || jsonb_build_object('status','slot_conflict'); end if;

  snapshot := lamthem.match_snapshot(job.requester_id,job.id,offer.radius,'manual',false,now_at);
  if snapshot->>'status' <> 'ok'
    or not exists (select from jsonb_array_elements(snapshot->'candidates') c
      where c->>'id' = lamthem.match_candidate_key(job.id,actor)) then
    return response || jsonb_build_object('status','ineligible');
  end if;

  insert into lamthem.recruitment_assignments(invitation_id,confirmed_at) values (p_invitation,now_at);
  insert into lamthem.match_bookings(worker_id,job_id,starts_at,ends_at)
    select actor,job.id,starts_at,ends_at from lamthem.job_slots where job_id = job.id order by starts_at;
  update lamthem.invitations set state = 'accepted', decided_at = now_at where id = p_invitation;
  insert into lamthem.invitation_events(recipient_id,invitation_id,kind,happened_at) values
    (actor,p_invitation,'accepted',now_at),(job.requester_id,p_invitation,'worker_accepted',now_at);
  if occupied + 1 = job.headcount then
    perform lamthem.close_invitations(job.id,now_at);
    insert into lamthem.invitation_events(recipient_id,invitation_id,kind,happened_at)
      values (job.requester_id,p_invitation,'filled',now_at);
  end if;
  return response || jsonb_build_object('status','accepted');
end;
$$;

create function lamthem.stop_recruitment(p_owner uuid, p_job_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  now_at timestamptz;
  requested integer;
begin
  select headcount into requested from lamthem.jobs
    where id = p_job_id and requester_id = actor and state = 'confirmed' for no key update;
  if not found then raise exception 'LAMTHEM_INVITATION_DENIED' using errcode = '42501'; end if;
  if (select count(distinct worker_id) from lamthem.match_bookings where job_id = p_job_id) >= requested then
    return jsonb_build_object('owner',actor,'status','full');
  end if;
  if not exists(select from lamthem.invitation_recruitments where job_id = p_job_id) then
    return jsonb_build_object('owner',actor,'status','ready');
  end if;
  now_at := clock_timestamp();
  update lamthem.invitation_recruitments set stopped_at = now_at where job_id = p_job_id and stopped_at is null;
  if found then perform lamthem.close_invitations(p_job_id,now_at); end if;
  return jsonb_build_object('owner',actor,'status','stopped');
end;
$$;

create function lamthem.invitation_progress(p_owner uuid, p_job_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  job lamthem.jobs%rowtype;
  now_at timestamptz := statement_timestamp();
  confirmed integer;
  invites jsonb;
  pending integer;
  refused integer;
  stopped timestamptz;
begin
  select * into job from lamthem.jobs where requester_id = actor and id = p_job_id and state = 'confirmed';
  if not found then raise exception 'LAMTHEM_INVITATION_DENIED' using errcode = '42501'; end if;
  select stopped_at into stopped from lamthem.invitation_recruitments where job_id = job.id;
  select count(distinct worker_id) into confirmed from lamthem.match_bookings where job_id = job.id;
  select count(*) filter (where state = 'open'), count(*) filter (where state = 'refused'),
    coalesce(jsonb_agg(jsonb_build_object('id',id,'candidate',candidate,'name',display_name,'avatar',avatar_url,
      'state',state,'expires_at',expires_at) order by sent_at desc,id),'[]')
  into pending, refused, invites
  from (
    select i.id, lamthem.match_candidate_key(job.id,i.worker_id) as candidate,
      p.display_name, p.avatar_url, lamthem.invitation_state(i.state,i.expires_at,now_at) as state,
      i.expires_at,i.sent_at
    from lamthem.invitations i join lamthem.profiles p on p.user_id = i.worker_id where i.job_id = job.id
  ) cards;
  return jsonb_build_object('owner',actor,'state',case when confirmed >= job.headcount then 'filled'
    when stopped is not null then 'stopped' when invites <> '[]' then 'recruiting' else 'ready' end,
    'headcount',job.headcount,'confirmed',confirmed,'remaining',greatest(0,job.headcount - confirmed),
    'pending',pending,'refused',refused,'invitations',invites);
end;
$$;

create function lamthem.invitation_item(p_offer lamthem.invitations, p_terms jsonb, p_requester text,
  p_assigned boolean, p_now timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',p_offer.id,'state',lamthem.invitation_state(p_offer.state,p_offer.expires_at,p_now),
    'sent_at',p_offer.sent_at,'expires_at',p_offer.expires_at,'distance_m',p_offer.distance_m,
    'requester',p_requester,'activity',p_terms->>'activity','days',p_terms->'days','slots',p_terms->'slots',
    'area',case when p_terms->>'area' ~ '[0-9]' then '' else
      lamthem.invitation_preview_text(p_terms->>'area',p_terms->>'address') end,
    'requirements',lamthem.invitation_preview_text(p_terms->>'requirements',p_terms->>'address'),
    'notes',lamthem.invitation_preview_text(p_terms->>'notes',p_terms->>'address'),
    'individual_vnd',p_terms->'individual_vnd','pay_type',p_terms->'pay_type','pay_vnd',p_terms->'pay_vnd')
    || case when p_assigned and p_offer.state = 'accepted' then jsonb_build_object('address',p_terms->>'address')
      else '{}'::jsonb end;
$$;

create function lamthem.invitation_inbox(p_owner uuid, p_accepted boolean, p_before uuid, p_invitation uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  before_time timestamptz;
  result jsonb;
  pending integer;
begin
  if p_before is not null then
    select sent_at into before_time from lamthem.invitations where id = p_before and worker_id = actor;
    if not found then raise exception 'LAMTHEM_INVITATION_DENIED' using errcode = '42501'; end if;
  end if;
  select coalesce(jsonb_agg(item order by sent_at desc,id desc),'[]') into result from (
    select i.id,i.sent_at,lamthem.invitation_item(i,r.terms,p.display_name,a.invitation_id is not null,statement_timestamp()) as item
    from lamthem.invitations i join lamthem.invitation_recruitments r on r.job_id = i.job_id
    join lamthem.jobs j on j.id = i.job_id join lamthem.profiles p on p.user_id = j.requester_id
    left join lamthem.recruitment_assignments a on a.invitation_id = i.id
    where i.worker_id = actor and (
      (p_invitation is not null and i.id = p_invitation)
      or (p_invitation is null and (i.state = 'accepted') = p_accepted
        and (before_time is null or (i.sent_at,i.id) < (before_time,p_before)))
    )
    order by i.sent_at desc,i.id desc limit 21
  ) cards;
  if p_invitation is not null then
    if result = '[]' then raise exception 'LAMTHEM_INVITATION_DENIED' using errcode = '42501'; end if;
    return jsonb_build_object('owner',actor,'invitation',result->0,'server_now',statement_timestamp());
  end if;
  select count(*) into pending from lamthem.invitations
    where worker_id = actor and state = 'open' and expires_at > statement_timestamp();
  return jsonb_build_object('owner',actor,'invitations',case when jsonb_array_length(result) > 20 then result - 20 else result end,
    'next',case when jsonb_array_length(result) > 20 then result->19->>'id' end,
    'pending',pending,'server_now',statement_timestamp());
end;
$$;

create function lamthem.invitation_calendar(p_owner uuid, p_first date, p_last date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
begin
  if p_first is null or p_last is null or p_last - p_first not between 0 and 42 then
    raise exception 'LAMTHEM_CALENDAR_RANGE' using errcode = '22023';
  end if;
  return jsonb_build_object('owner',actor,'bookings',coalesce((
    select jsonb_agg(jsonb_build_object('id',i.id,'title',r.terms->>'activity',
      'day',to_char(b.starts_at at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD'),
      'start',to_char(b.starts_at at time zone 'Asia/Ho_Chi_Minh','HH24:MI'),
      'end',case when (b.ends_at at time zone 'Asia/Ho_Chi_Minh')::date
        > (b.starts_at at time zone 'Asia/Ho_Chi_Minh')::date then '24:00'
        else to_char(b.ends_at at time zone 'Asia/Ho_Chi_Minh','HH24:MI') end) order by b.starts_at,i.id)
    from lamthem.match_bookings b join lamthem.invitations i on i.worker_id = b.worker_id and i.job_id = b.job_id
    join lamthem.recruitment_assignments a on a.invitation_id = i.id
    join lamthem.invitation_recruitments r on r.job_id = b.job_id
    where b.worker_id = actor and b.starts_at >= p_first::timestamp at time zone 'Asia/Ho_Chi_Minh'
      and b.starts_at < (p_last + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh'
  ),'[]'));
end;
$$;

create function lamthem.invitation_notifications(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
begin
  return jsonb_build_object('owner',actor,'notifications',coalesce((
    select jsonb_agg(e.item order by e.id desc) from (
      select n.id,jsonb_build_object('kind',case when n.kind = 'received'
          and lamthem.invitation_state(i.state,i.expires_at,statement_timestamp()) = 'expired'
          then 'expired' else n.kind end,
        'activity',r.terms->>'activity','at',n.happened_at,
        'invitation',case when i.worker_id = actor then i.id end,
        'job',case when j.requester_id = actor then j.id end) as item
      from lamthem.invitation_events n join lamthem.invitations i on i.id = n.invitation_id
      join lamthem.invitation_recruitments r on r.job_id = i.job_id join lamthem.jobs j on j.id = i.job_id
      where n.recipient_id = actor and (n.kind <> 'received' or i.state = 'open')
      order by n.id desc limit 50
    ) e
  ),'[]'));
end;
$$;

create function public.lamthem_invitation_wave(p_owner uuid, p_job_id uuid, p_mode text, p_radius text, p_expand boolean,
  p_selected text[], p_expected text[] default null, p_key uuid default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select lamthem.invitation_wave(p_owner,p_job_id,p_mode,p_radius,p_expand,p_selected,p_expected,p_key);
$$;

create function public.lamthem_respond_invitation(p_owner uuid, p_invitation uuid, p_accept boolean)
returns jsonb language sql security invoker set search_path = '' as $$
  select lamthem.respond_invitation(p_owner,p_invitation,p_accept);
$$;

create function public.lamthem_stop_recruitment(p_owner uuid, p_job_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select lamthem.stop_recruitment(p_owner,p_job_id);
$$;

create function public.lamthem_invitation_progress(p_owner uuid, p_job_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.invitation_progress(p_owner,p_job_id);
$$;

create function public.lamthem_invitation_inbox(p_owner uuid, p_accepted boolean default false,
  p_before uuid default null, p_invitation uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.invitation_inbox(p_owner,p_accepted,p_before,p_invitation);
$$;

create function public.lamthem_invitation_calendar(p_owner uuid, p_first date, p_last date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.invitation_calendar(p_owner,p_first,p_last);
$$;

create function public.lamthem_invitation_notifications(p_owner uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.invitation_notifications(p_owner);
$$;

revoke all on function lamthem.invitation_state(text,timestamptz,timestamptz),
  lamthem.invitation_deadline(timestamptz,timestamptz), lamthem.invitation_terms(uuid),
  lamthem.invitation_preview_text(text,text), lamthem.close_invitations(uuid,timestamptz),
  lamthem.invitation_item(lamthem.invitations,jsonb,text,boolean,timestamptz),
  lamthem.invitation_wave(uuid,uuid,text,text,boolean,text[],text[],uuid),
  lamthem.respond_invitation(uuid,uuid,boolean), lamthem.stop_recruitment(uuid,uuid),
  lamthem.invitation_progress(uuid,uuid), lamthem.invitation_inbox(uuid,boolean,uuid,uuid),
  lamthem.invitation_calendar(uuid,date,date), lamthem.invitation_notifications(uuid),
  public.lamthem_invitation_wave(uuid,uuid,text,text,boolean,text[],text[],uuid),
  public.lamthem_respond_invitation(uuid,uuid,boolean), public.lamthem_stop_recruitment(uuid,uuid),
  public.lamthem_invitation_progress(uuid,uuid), public.lamthem_invitation_inbox(uuid,boolean,uuid,uuid),
  public.lamthem_invitation_calendar(uuid,date,date), public.lamthem_invitation_notifications(uuid)
  from public, anon, authenticated, service_role;

grant execute on function lamthem.invitation_wave(uuid,uuid,text,text,boolean,text[],text[],uuid),
  lamthem.respond_invitation(uuid,uuid,boolean), lamthem.stop_recruitment(uuid,uuid),
  lamthem.invitation_progress(uuid,uuid), lamthem.invitation_inbox(uuid,boolean,uuid,uuid),
  lamthem.invitation_calendar(uuid,date,date), lamthem.invitation_notifications(uuid),
  public.lamthem_invitation_wave(uuid,uuid,text,text,boolean,text[],text[],uuid),
  public.lamthem_respond_invitation(uuid,uuid,boolean), public.lamthem_stop_recruitment(uuid,uuid),
  public.lamthem_invitation_progress(uuid,uuid), public.lamthem_invitation_inbox(uuid,boolean,uuid,uuid),
  public.lamthem_invitation_calendar(uuid,date,date), public.lamthem_invitation_notifications(uuid)
  to authenticated;

-- Keep shared HOME AI tables and extensions outside the transaction.
lock table only lamthem.jobs, only lamthem.profiles in share row exclusive mode nowait;
alter table lamthem.invitation_recruitments add foreign key (job_id) references lamthem.jobs(id);
alter table lamthem.invitations add foreign key (worker_id) references lamthem.profiles(user_id);

commit;
