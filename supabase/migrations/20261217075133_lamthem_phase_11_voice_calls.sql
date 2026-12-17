begin;

set local lock_timeout='250ms';
set local statement_timeout='5s';

create table lamthem.voice_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  pilot_only boolean not null default true
);
insert into lamthem.voice_settings default values;

create table lamthem.voice_pilot_users (
  user_id uuid primary key
);

create table lamthem.voice_calls (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references lamthem.chat_threads(invitation_id),
  caller_id uuid not null,
  callee_id uuid not null check (callee_id<>caller_id),
  caller_session uuid not null,
  callee_session uuid,
  caller_claim uuid not null,
  callee_claim uuid,
  caller_voice_id text not null unique default ('lt_'||left(replace(gen_random_uuid()::text,'-',''),28)),
  callee_voice_id text not null unique default ('lt_'||left(replace(gen_random_uuid()::text,'-',''),28)),
  provider_id text unique,
  state text not null default 'offered' check (state in (
    'offered','accepted','ready','dialing','active','declined','cancelled','missed','unavailable','failed','ended')),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  connected_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer check (duration_seconds>=0),
  stopping boolean not null default false,
  unique (caller_id, caller_claim),
  check ((callee_claim is null)=(callee_session is null)),
  check ((state in ('declined','cancelled','missed','unavailable','failed','ended'))=(ended_at is not null)),
  check (caller_voice_id<>callee_voice_id)
);
create index lamthem_voice_caller_created on lamthem.voice_calls(caller_id,created_at desc);
create index lamthem_voice_callee_created on lamthem.voice_calls(callee_id,created_at desc);

alter table lamthem.voice_calls enable row level security;
alter table lamthem.voice_calls force row level security;
alter table lamthem.voice_settings enable row level security;
alter table lamthem.voice_settings force row level security;
alter table lamthem.voice_pilot_users enable row level security;
alter table lamthem.voice_pilot_users force row level security;
revoke all on lamthem.voice_calls,lamthem.voice_settings,lamthem.voice_pilot_users from public,anon,authenticated,service_role;

create function lamthem.voice_session_valid(p_user uuid,p_session uuid)
returns boolean language sql stable set search_path = ''
return exists(select from auth.sessions where id=p_session and user_id=p_user
  and (not_after is null or not_after>statement_timestamp()));

create function lamthem.voice_actor(p_owner uuid)
returns uuid language plpgsql stable set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  session_claim text := auth.jwt()->>'session_id';
  session_id uuid;
begin
  if coalesce(session_claim,'') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    raise exception 'LAMTHEM_VOICE_FORBIDDEN' using errcode='42501';
  end if;
  session_id := session_claim::uuid;
  if not lamthem.voice_session_valid(actor,session_id) then
    raise exception 'LAMTHEM_VOICE_FORBIDDEN' using errcode='42501';
  end if;
  return session_id;
end;
$$;

create function lamthem.voice_allowed(p_actor uuid,p_peer uuid default null)
returns boolean language sql stable set search_path = ''
return coalesce((
  select enabled and (
    not pilot_only or (
      exists(select from lamthem.voice_pilot_users where user_id=p_actor)
      and (p_peer is null or exists(select from lamthem.voice_pilot_users where user_id=p_peer))
    )
  )
  from lamthem.voice_settings where singleton
),false);

create function lamthem.voice_is_pending(p_state text)
returns boolean language sql immutable set search_path = ''
return p_state in ('offered','accepted','ready');

create function lamthem.voice_payload(c lamthem.voice_calls,p_actor uuid,p_session uuid,p_claim uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id',c.id,'invitation',c.invitation_id,'outgoing',c.caller_id=p_actor,
    'controlled', coalesce(case when c.caller_id=p_actor then c.caller_claim=p_claim and c.caller_session=p_session
      else c.callee_claim=p_claim and c.callee_session=p_session end,false),
    'can_connect',c.state='dialing' and not c.stopping and c.expires_at>statement_timestamp() and lamthem.voice_allowed(c.caller_id,c.callee_id)
      and lamthem.voice_session_valid(c.caller_id,c.caller_session) and lamthem.voice_session_valid(c.callee_id,c.callee_session)
      and exists(select from lamthem.chat_status(c.invitation_id,statement_timestamp()) where reason='open'),
    'state',case when lamthem.voice_is_pending(c.state) and c.expires_at<=statement_timestamp() then 'missed' else c.state end,
    'started_at',c.created_at,'expires_at',c.expires_at,'connected_at',c.connected_at,
    'ended_at',coalesce(c.ended_at,case when lamthem.voice_is_pending(c.state) and c.expires_at<=statement_timestamp() then c.expires_at end),
    'duration_seconds',c.duration_seconds,'stopping',c.stopping,'server_now',statement_timestamp(),
    'name',p.display_name,'avatar',p.avatar_url,'provider_id',c.provider_id
  ) from (values(case when c.caller_id=p_actor then c.callee_id else c.caller_id end)) peer(id)
  left join lamthem.profiles p on p.user_id=peer.id;
$$;

create function lamthem.voice_snapshot(p_owner uuid,p_call uuid,p_claim uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  session_id uuid := lamthem.voice_actor(p_owner);
  c lamthem.voice_calls%rowtype;
begin
  if p_call is not null then
    select * into c from lamthem.voice_calls where id=p_call and p_owner in (caller_id,callee_id);
    if not found then raise exception 'LAMTHEM_VOICE_FORBIDDEN' using errcode='42501'; end if;
  else
    select * into c from lamthem.voice_calls v where p_owner in (v.caller_id,v.callee_id)
      and (v.state in ('dialing','active') or (lamthem.voice_is_pending(v.state) and v.expires_at>statement_timestamp()))
      order by v.created_at desc limit 1;
  end if;
  return jsonb_build_object('owner',p_owner,'enabled',lamthem.voice_allowed(p_owner),
    'call',case when c.id is not null then lamthem.voice_payload(c,p_owner,session_id,p_claim) end);
end;
$$;

create function lamthem.voice_begin(p_owner uuid,p_invitation uuid,p_claim uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  session_id uuid := lamthem.voice_actor(p_owner);
  t lamthem.chat_threads;
  c lamthem.voice_calls%rowtype;
  peer uuid;
  deadline timestamptz;
  at_time timestamptz;
begin
  if p_claim is null then raise exception 'LAMTHEM_VOICE_INPUT' using errcode='22023'; end if;
  if not lamthem.voice_allowed(p_owner) then raise exception 'LAMTHEM_VOICE_CLOSED'; end if;
  t := lamthem.chat_member_lock(p_owner,p_invitation);
  peer := case when t.requester_id=p_owner then t.worker_id else t.requester_id end;

  -- Lock each participant in a consistent order, even for different assignments.
  perform pg_advisory_xact_lock(hashtextextended('lamthem:voice:'||least(p_owner,peer)::text,0));
  perform pg_advisory_xact_lock(hashtextextended('lamthem:voice:'||greatest(p_owner,peer)::text,0));

  select * into c from lamthem.voice_calls where caller_id=p_owner and caller_claim=p_claim;
  if found then
    if c.invitation_id<>p_invitation or c.caller_session<>session_id then
      raise exception 'LAMTHEM_VOICE_FORBIDDEN' using errcode='42501';
    end if;
    return jsonb_build_object('owner',p_owner,'call',lamthem.voice_payload(c,p_owner,session_id,p_claim));
  end if;

  at_time := clock_timestamp();
  select closes_at into deadline from lamthem.chat_status(p_invitation,at_time) where reason='open';
  if deadline is null or not lamthem.voice_allowed(p_owner,peer) then raise exception 'LAMTHEM_VOICE_CLOSED'; end if;

  if exists(select from lamthem.voice_calls v where (v.caller_id in (p_owner,peer) or v.callee_id in (p_owner,peer))
    and (v.state in ('dialing','active') or (lamthem.voice_is_pending(v.state) and v.expires_at>at_time))) then
    raise exception 'LAMTHEM_VOICE_BUSY';
  end if;
  if (select count(*) from lamthem.voice_calls where caller_id=p_owner and created_at>at_time-interval '1 minute')>=6 then
    raise exception 'LAMTHEM_VOICE_RATE_LIMIT';
  end if;
  insert into lamthem.voice_calls(invitation_id,caller_id,callee_id,caller_session,caller_claim,created_at,expires_at)
    values(p_invitation,p_owner,peer,session_id,p_claim,at_time,least(deadline,at_time+interval '30 seconds'))
    returning * into c;
  return jsonb_build_object('owner',p_owner,'call',lamthem.voice_payload(c,p_owner,session_id,p_claim));
end;
$$;

create function lamthem.voice_action(p_owner uuid,p_call uuid,p_claim uuid,p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  session_id uuid := lamthem.voice_actor(p_owner);
  c lamthem.voice_calls%rowtype;
  at_time timestamptz;
  controlled boolean;
begin
  if p_claim is null or p_action is null or p_action not in ('accept','ready','decline','finish','unavailable') then
    raise exception 'LAMTHEM_VOICE_INPUT' using errcode='22023';
  end if;
  select * into c from lamthem.voice_calls where id=p_call and p_owner in (caller_id,callee_id);
  if not found then raise exception 'LAMTHEM_VOICE_FORBIDDEN' using errcode='42501'; end if;
  if p_action in ('accept','ready') then perform lamthem.chat_member_lock(p_owner,c.invitation_id); end if;
  select * into c from lamthem.voice_calls where id=p_call for update;
  at_time := clock_timestamp();
  controlled := coalesce(case when p_owner=c.caller_id then c.caller_claim=p_claim and c.caller_session=session_id
    else c.callee_claim=p_claim and c.callee_session=session_id end,false);

  if p_action in ('accept','ready','decline') and p_owner<>c.callee_id then
    raise exception 'LAMTHEM_VOICE_FORBIDDEN' using errcode='42501';
  end if;
  if p_action in ('ready','finish','unavailable') and not controlled then
    raise exception 'LAMTHEM_VOICE_FORBIDDEN' using errcode='42501';
  end if;

  if lamthem.voice_is_pending(c.state) and c.expires_at<=at_time then
    update lamthem.voice_calls set state='missed',ended_at=c.expires_at where id=p_call returning * into c;
  elsif p_action in ('accept','ready') then
    if not lamthem.voice_allowed(c.caller_id,c.callee_id)
      or not exists(select from lamthem.chat_status(c.invitation_id,at_time) where reason='open') then
      raise exception 'LAMTHEM_VOICE_CLOSED';
    end if;
    if p_action='accept' and c.state='offered' then
      update lamthem.voice_calls set state='accepted',callee_claim=p_claim,callee_session=session_id
        where id=p_call returning * into c;
    elsif p_action='ready' and c.state='accepted' then
      update lamthem.voice_calls set state='ready' where id=p_call returning * into c;
    elsif not controlled then
      raise exception 'LAMTHEM_VOICE_BUSY';
    end if;
  elsif p_action='decline' and c.state='offered' then
    update lamthem.voice_calls set state='declined',ended_at=at_time where id=p_call returning * into c;
  elsif p_action in ('finish','unavailable') and c.ended_at is null then
    if c.provider_id is null then
      update lamthem.voice_calls set state=case when p_action='unavailable' then 'unavailable' else 'cancelled' end,
        ended_at=at_time where id=p_call returning * into c;
    elsif not c.stopping then
      -- A browser cannot release a live provider call's busy slot.
      update lamthem.voice_calls set stopping=true where id=p_call returning * into c;
    end if;
  end if;
  return jsonb_build_object('owner',p_owner,'call',lamthem.voice_payload(c,p_owner,session_id,p_claim));
end;
$$;

create function lamthem.voice_identity(p_owner uuid,p_call uuid,p_claim uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  session_id uuid := lamthem.voice_actor(p_owner);
  c lamthem.voice_calls%rowtype;
  caller boolean;
begin
  select * into c from lamthem.voice_calls where id=p_call and p_owner in (caller_id,callee_id);
  if not found then raise exception 'LAMTHEM_VOICE_FORBIDDEN' using errcode='42501'; end if;
  caller := c.caller_id=p_owner;
  if p_claim is null or not coalesce(case when caller then c.caller_claim=p_claim and c.caller_session=session_id
    else c.callee_claim=p_claim and c.callee_session=session_id end,false) then
    raise exception 'LAMTHEM_VOICE_FORBIDDEN' using errcode='42501';
  end if;
  if c.stopping or not lamthem.voice_allowed(c.caller_id,c.callee_id)
    or (c.state<>'active' and (c.expires_at<=statement_timestamp()
    or not (case when caller then c.state='ready' else c.state='accepted' end)
    or not exists(select from lamthem.chat_status(c.invitation_id,statement_timestamp()) where reason='open'))) then
    raise exception 'LAMTHEM_VOICE_CLOSED';
  end if;
  return jsonb_build_object('owner',p_owner,
    'self',case when caller then c.caller_voice_id else c.callee_voice_id end,
    'peer',case when caller then c.callee_voice_id else c.caller_voice_id end);
end;
$$;

create function lamthem.voice_route(p_call uuid,p_from text,p_to text,p_provider text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c lamthem.voice_calls%rowtype;
  ring_seconds integer;
  at_time timestamptz;
begin
  if p_provider is null or p_provider !~ '^[a-zA-Z0-9_-]{1,128}$' then return null; end if;
  select * into c from lamthem.voice_calls where id=p_call and caller_voice_id=p_from and callee_voice_id=p_to;
  if not found then return null; end if;
  perform lamthem.chat_member_lock(c.caller_id,c.invitation_id);
  select * into c from lamthem.voice_calls where id=p_call for update;

  at_time := clock_timestamp();
  ring_seconds := floor(extract(epoch from (c.expires_at-at_time)))::integer;
  if ring_seconds<1 or not lamthem.voice_allowed(c.caller_id,c.callee_id) or c.stopping
    or not (c.state='ready' or (c.state='dialing' and c.provider_id=p_provider))
    or not lamthem.voice_session_valid(c.caller_id,c.caller_session)
    or not lamthem.voice_session_valid(c.callee_id,c.callee_session)
    or not exists(select from lamthem.chat_status(c.invitation_id,at_time) where reason='open') then
    return null;
  end if;
  if c.state='ready' then
    update lamthem.voice_calls set state='dialing', provider_id=p_provider where id=p_call;
  end if;
  return jsonb_build_object('id',p_call,'from',c.caller_voice_id,'to',c.callee_voice_id,'timeout',ring_seconds);
end;
$$;

create function lamthem.voice_provider_event(p_provider text,p_state text,p_from text,p_to text,p_duration integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  c lamthem.voice_calls%rowtype;
  at_time timestamptz := clock_timestamp();
begin
  if p_state is null or p_state not in ('active','declined','missed','unavailable','failed','ended') then return false; end if;
  select * into c from lamthem.voice_calls where provider_id=p_provider and caller_voice_id=p_from and callee_voice_id=p_to for update;
  if not found or c.ended_at is not null then return false; end if;
  if p_state='active' then
    if c.state<>'dialing' or c.stopping then return false; end if;
    update lamthem.voice_calls set state='active',connected_at=at_time where id=c.id;
  else
    update lamthem.voice_calls set state=case when c.connected_at is not null or coalesce(p_duration,0)>0 then 'ended'
      when c.stopping then 'cancelled' when p_state='ended' then 'missed' else p_state end,
      ended_at=at_time,duration_seconds=coalesce(p_duration,case when c.connected_at is not null
        then greatest(0,floor(extract(epoch from at_time-c.connected_at))::integer) end) where id=c.id;
  end if;
  return true;
end;
$$;

create function lamthem.voice_signal()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(jsonb_build_object('id',new.id),'voice','lamthem-chat-user:'||new.caller_id,true);
  perform realtime.send(jsonb_build_object('id',new.id),'voice','lamthem-chat-user:'||new.callee_id,true);
  return new;
end;
$$;
create trigger lamthem_voice_signal after insert or update of state,stopping on lamthem.voice_calls
  for each row execute function lamthem.voice_signal();

create function public.lamthem_voice_snapshot(p_owner uuid,p_call uuid default null,p_claim uuid default null)
returns jsonb language sql stable security invoker set search_path = ''
return lamthem.voice_snapshot(p_owner,p_call,p_claim);

create function public.lamthem_voice_begin(p_owner uuid,p_invitation uuid,p_claim uuid)
returns jsonb language sql security invoker set search_path = ''
return lamthem.voice_begin(p_owner,p_invitation,p_claim);

create function public.lamthem_voice_action(p_owner uuid,p_call uuid,p_claim uuid,p_action text)
returns jsonb language sql security invoker set search_path = ''
return lamthem.voice_action(p_owner,p_call,p_claim,p_action);

create function public.lamthem_voice_identity(p_owner uuid,p_call uuid,p_claim uuid)
returns jsonb language sql stable security invoker set search_path = ''
return lamthem.voice_identity(p_owner,p_call,p_claim);

create function public.lamthem_voice_route(p_call uuid,p_from text,p_to text,p_provider text)
returns jsonb language sql security invoker set search_path = ''
return lamthem.voice_route(p_call,p_from,p_to,p_provider);

create function public.lamthem_voice_provider_event(p_provider text,p_state text,p_from text,p_to text,p_duration integer)
returns boolean language sql security invoker set search_path = ''
return lamthem.voice_provider_event(p_provider,p_state,p_from,p_to,p_duration);

revoke all on function lamthem.voice_session_valid(uuid,uuid),lamthem.voice_actor(uuid),lamthem.voice_allowed(uuid,uuid),
  lamthem.voice_is_pending(text),lamthem.voice_payload(lamthem.voice_calls,uuid,uuid,uuid),lamthem.voice_signal(),
  lamthem.voice_snapshot(uuid,uuid,uuid),lamthem.voice_begin(uuid,uuid,uuid),lamthem.voice_action(uuid,uuid,uuid,text),
  lamthem.voice_identity(uuid,uuid,uuid),lamthem.voice_route(uuid,text,text,text),lamthem.voice_provider_event(text,text,text,text,integer),
  public.lamthem_voice_snapshot(uuid,uuid,uuid),public.lamthem_voice_begin(uuid,uuid,uuid),public.lamthem_voice_action(uuid,uuid,uuid,text),
  public.lamthem_voice_identity(uuid,uuid,uuid),public.lamthem_voice_route(uuid,text,text,text),public.lamthem_voice_provider_event(text,text,text,text,integer)
  from public,anon,authenticated,service_role;

grant execute on function lamthem.voice_snapshot(uuid,uuid,uuid),lamthem.voice_begin(uuid,uuid,uuid),
  lamthem.voice_action(uuid,uuid,uuid,text),lamthem.voice_identity(uuid,uuid,uuid),
  public.lamthem_voice_snapshot(uuid,uuid,uuid),public.lamthem_voice_begin(uuid,uuid,uuid),
  public.lamthem_voice_action(uuid,uuid,uuid,text),public.lamthem_voice_identity(uuid,uuid,uuid) to authenticated;
grant execute on function lamthem.voice_route(uuid,text,text,text),lamthem.voice_provider_event(text,text,text,text,integer),
  public.lamthem_voice_route(uuid,text,text,text),public.lamthem_voice_provider_event(text,text,text,text,integer) to service_role;

commit;
