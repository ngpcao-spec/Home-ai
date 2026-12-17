begin;

set local lock_timeout = '250ms';

create table lamthem.chat_settings (
  singleton boolean primary key default true check (singleton),
  writes_enabled boolean not null default true
);
insert into lamthem.chat_settings default values;

create table lamthem.chat_threads (
  invitation_id uuid primary key references lamthem.recruitment_assignments(invitation_id),
  requester_id uuid not null,
  worker_id uuid not null check (worker_id<>requester_id)
);

create index lamthem_chat_threads_requester_idx on lamthem.chat_threads(requester_id,invitation_id);
create index lamthem_chat_threads_worker_idx on lamthem.chat_threads(worker_id,invitation_id);

create table lamthem.chat_broadcasts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references lamthem.jobs(id),
  client_key uuid not null,
  body text not null check (char_length(body) between 1 and 1000),
  audience text not null,
  delivered integer not null check (delivered>0),
  unique (job_id,client_key)
);

create table lamthem.chat_messages (
  id bigint generated always as identity primary key,
  invitation_id uuid not null references lamthem.chat_threads(invitation_id),
  sender_id uuid not null,
  client_key uuid,
  broadcast_id uuid references lamthem.chat_broadcasts(id),
  body text check (char_length(body) between 1 and 1000),
  photo_path text unique,
  photo_digest text check (photo_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default clock_timestamp(),
  check (num_nonnulls(client_key,broadcast_id)=1),
  check (num_nonnulls(body,photo_path)=1),
  check ((photo_path is null)=(photo_digest is null)),
  check (broadcast_id is null or body is not null),
  unique (invitation_id,sender_id,client_key),
  unique (broadcast_id,invitation_id)
);

create index lamthem_chat_messages_thread_idx on lamthem.chat_messages(invitation_id,id);

create table lamthem.chat_reads (
  invitation_id uuid references lamthem.chat_threads(invitation_id),
  user_id uuid,
  last_read_id bigint not null check (last_read_id>0),
  primary key (invitation_id,user_id)
);

-- A photo is visible only after its immutable message has been committed.
create table lamthem.chat_photo_uploads (
  invitation_id uuid references lamthem.chat_threads(invitation_id),
  sender_id uuid,
  client_key uuid,
  digest text not null check (digest ~ '^[a-f0-9]{64}$'),
  discarded boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  primary key (invitation_id,sender_id,client_key)
);

alter table lamthem.chat_settings enable row level security;
alter table lamthem.chat_settings force row level security;
alter table lamthem.chat_threads enable row level security;
alter table lamthem.chat_threads force row level security;
alter table lamthem.chat_broadcasts enable row level security;
alter table lamthem.chat_broadcasts force row level security;
alter table lamthem.chat_messages enable row level security;
alter table lamthem.chat_messages force row level security;
alter table lamthem.chat_reads enable row level security;
alter table lamthem.chat_reads force row level security;
alter table lamthem.chat_photo_uploads enable row level security;
alter table lamthem.chat_photo_uploads force row level security;
revoke all on lamthem.chat_settings,lamthem.chat_threads,lamthem.chat_broadcasts,lamthem.chat_messages,
  lamthem.chat_reads,lamthem.chat_photo_uploads from public,anon,authenticated,service_role;
revoke all on sequence lamthem.chat_messages_id_seq from public,anon,authenticated,service_role;

create function lamthem.stage_chat_thread()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Acceptance inserts its assignment before updating the invitation to accepted.
  insert into lamthem.chat_threads(invitation_id,requester_id,worker_id)
    select i.id,j.requester_id,i.worker_id from lamthem.invitations i join lamthem.jobs j on j.id=i.job_id
    where i.id=new.invitation_id;
  return new;
end;
$$;

create function lamthem.chat_participant(p_actor uuid,p_invitation uuid)
returns lamthem.chat_threads language plpgsql stable set search_path = '' as $$
declare
  thread lamthem.chat_threads%rowtype;
begin
  select t.* into thread from lamthem.chat_threads t join lamthem.invitations i on i.id=t.invitation_id
  where t.invitation_id=p_invitation and (t.requester_id=p_actor or t.worker_id=p_actor) and i.state='accepted';
  if not found then raise exception 'LAMTHEM_CHAT_FORBIDDEN' using errcode='42501'; end if;
  return thread;
end;
$$;

create function lamthem.chat_member_lock(p_actor uuid,p_invitation uuid)
returns lamthem.chat_threads language plpgsql set search_path = '' as $$
begin
  perform lamthem.chat_participant(p_actor,p_invitation);
  -- The mission transitions and acceptance also lock this job before changing an assignment.
  perform 1 from lamthem.jobs j join lamthem.invitations i on i.job_id=j.id
    where i.id=p_invitation for no key update of j;
  return lamthem.chat_participant(p_actor,p_invitation);
end;
$$;

create function lamthem.chat_status(p_invitation uuid,p_now timestamptz)
returns table(reason text,closes_at timestamptz)
language sql stable set search_path = '' as $$
  select case
      when a.cancelled_at is not null or j.state<>'confirmed' then 'cancelled'
      when not coalesce(policy.writes_enabled,false) then 'paused'
      when b.last_end is null or b.last_end + interval '48 hours' <= p_now then 'expired'
      else 'open' end,
    case when a.cancelled_at is not null then a.cancelled_at else b.last_end + interval '48 hours' end
  from lamthem.recruitment_assignments a
  join lamthem.invitations i on i.id=a.invitation_id
  join lamthem.jobs j on j.id=i.job_id
  left join lamthem.chat_settings policy on policy.singleton
  cross join lateral (select max(s.ends_at) as last_end from lamthem.job_slots s where s.job_id=j.id) b
  where a.invitation_id=p_invitation;
$$;

create function lamthem.chat_require_open(p_invitation uuid)
returns void language plpgsql volatile set search_path = '' as $$
begin
  if not exists(select from lamthem.chat_status(p_invitation,clock_timestamp()) s where s.reason='open') then
    raise exception 'LAMTHEM_CHAT_CLOSED' using errcode='P0001';
  end if;
end;
$$;

create function lamthem.chat_text(p_body text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  content text := regexp_replace(p_body,'^[[:space:]]+|[[:space:]]+$','','g');
begin
  if content is null or char_length(content) not between 1 and 1000 then
    raise exception 'LAMTHEM_CHAT_TEXT_INVALID' using errcode='22023';
  end if;
  return content;
end;
$$;

create function lamthem.chat_message_json(p_message lamthem.chat_messages,p_actor uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',p_message.id::text,'mine',p_message.sender_id=p_actor,'text',p_message.body,
    'photo',p_message.photo_path is not null,'collective',p_message.broadcast_id is not null,'at',p_message.created_at,
    'key',case when p_message.sender_id=p_actor then p_message.client_key end);
$$;

create function lamthem.chat_history(p_owner uuid,p_invitation uuid,p_before bigint,p_after bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  thread lamthem.chat_threads := lamthem.chat_participant(actor,p_invitation);
  state jsonb;
  messages jsonb;
  more boolean;
begin
  if p_before is not null and p_after is not null or p_before<1 or p_after<0 then
    raise exception 'LAMTHEM_CHAT_CURSOR_INVALID' using errcode='22023';
  end if;
  select jsonb_build_object('reason',s.reason,'closes_at',s.closes_at,'server_now',statement_timestamp(),
    'name',p.display_name,'avatar',p.avatar_url,'activity',r.terms->>'activity',
    'job',i.job_id,'requester',actor=thread.requester_id,
    'read_through',coalesce((select last_read_id::text from lamthem.chat_reads where invitation_id=i.id and user_id=actor),'0'),
    'slots',r.terms->'slots','next_slot',b.slot)
    into state
  from lamthem.invitations i
  join lamthem.invitation_recruitments r on r.job_id=i.job_id
  left join lamthem.profiles p on p.user_id=case when actor=thread.requester_id then thread.worker_id else thread.requester_id end
  cross join lateral lamthem.chat_status(i.id,statement_timestamp()) s
  left join lateral (
    select slot from jsonb_array_elements(r.terms->'slots') with ordinality t(slot,position)
    order by ((slot->>'end')::timestamptz<=statement_timestamp()),position limit 1
  ) b on true
  where i.id=p_invitation;

  with page as (
    (select m as record,m.id from lamthem.chat_messages m
      where p_after is null and m.invitation_id=p_invitation and (p_before is null or m.id<p_before)
      order by m.id desc limit 31)
    union all
    (select m as record,m.id from lamthem.chat_messages m
      where p_after is not null and m.invitation_id=p_invitation and m.id>p_after
      order by m.id asc limit 31)
  ), ranked as (
    select page.*,row_number() over(order by case when p_after is null then -id else id end) as position from page
  )
  select coalesce(jsonb_agg(lamthem.chat_message_json(ranked.record,actor) order by ranked.id) filter (where ranked.position<=30),'[]'::jsonb),
    count(*)>30 into messages,more
  from ranked;
  return jsonb_build_object('owner',actor,'thread',state,'messages',messages,'more',more);
end;
$$;

create function lamthem.chat_send_text(p_owner uuid,p_invitation uuid,p_key uuid,p_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  content text := lamthem.chat_text(p_body);
  message lamthem.chat_messages%rowtype;
begin
  if p_key is null then raise exception 'LAMTHEM_CHAT_KEY_INVALID' using errcode='22023'; end if;
  perform lamthem.chat_member_lock(actor,p_invitation);
  select * into message from lamthem.chat_messages where invitation_id=p_invitation and sender_id=actor and client_key=p_key;
  if not found then
    perform lamthem.chat_require_open(p_invitation);
    insert into lamthem.chat_messages(invitation_id,sender_id,client_key,body)
      values(p_invitation,actor,p_key,content) returning * into message;
  elsif message.body is distinct from content then
    raise exception 'LAMTHEM_CHAT_KEY_CONFLICT' using errcode='22023';
  end if;
  return jsonb_build_object('owner',actor,'message',lamthem.chat_message_json(message,actor));
end;
$$;

create function lamthem.chat_mark_read(p_owner uuid,p_invitation uuid,p_last bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
begin
  perform lamthem.chat_participant(actor,p_invitation);
  if not exists(select from lamthem.chat_messages where invitation_id=p_invitation and id=p_last) then
    raise exception 'LAMTHEM_CHAT_CURSOR_INVALID' using errcode='22023';
  end if;

  insert into lamthem.chat_reads as r(invitation_id,user_id,last_read_id) values(p_invitation,actor,p_last)
    on conflict (invitation_id,user_id) do update set last_read_id=excluded.last_read_id where r.last_read_id<excluded.last_read_id;
  return jsonb_build_object('owner',actor);
end;
$$;

create function lamthem.chat_unread(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
begin
  return jsonb_build_object('owner',actor,'threads',coalesce((
    select jsonb_agg(n.item order by n.at desc,n.id) from (
      select jsonb_build_object('kind','chat_received','conversation',t.invitation_id,
        'activity',r.terms->>'activity','at',m.created_at) item,m.created_at at,t.invitation_id id
      from lamthem.chat_threads t
      join lamthem.invitations i on i.id=t.invitation_id and i.state='accepted'
      join lamthem.invitation_recruitments r on r.job_id=i.job_id
      left join lamthem.chat_reads seen on seen.invitation_id=t.invitation_id and seen.user_id=actor
      cross join lateral (
        select created_at from lamthem.chat_messages m
        where m.invitation_id=t.invitation_id and m.sender_id<>actor and m.id>coalesce(seen.last_read_id,0)
        order by m.id desc limit 1
      ) m
      where t.requester_id=actor or t.worker_id=actor
    ) n
  ),'[]'::jsonb));
end;
$$;


create function lamthem.chat_audience(p_job uuid,p_now timestamptz)
returns uuid[] language sql stable set search_path = '' as $$
  select coalesce(array_agg(t.invitation_id order by t.invitation_id),'{}'::uuid[])
  from lamthem.chat_threads t join lamthem.invitations i on i.id=t.invitation_id and i.state='accepted'
  cross join lateral lamthem.chat_status(t.invitation_id,p_now) s
  where i.job_id=p_job and s.reason='open';
$$;

create function lamthem.chat_broadcast(p_owner uuid,p_job uuid,p_key uuid,p_body text,p_audience text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  targets uuid[];
  audience text;
  content text;
  sent lamthem.chat_broadcasts%rowtype;
begin
  perform 1 from lamthem.jobs where id=p_job and requester_id=actor for no key update;
  if not found then raise exception 'LAMTHEM_CHAT_FORBIDDEN' using errcode='42501'; end if;

  if p_key is not null then
    content := lamthem.chat_text(p_body);
    select * into sent from lamthem.chat_broadcasts where job_id=p_job and client_key=p_key;
    if found then
      if sent.body is distinct from content or sent.audience is distinct from p_audience then
        raise exception 'LAMTHEM_CHAT_KEY_CONFLICT' using errcode='22023';
      end if;
      return jsonb_build_object('owner',actor,'status','sent','count',sent.delivered);
    end if;
  end if;

  targets := lamthem.chat_audience(p_job,clock_timestamp());
  audience := encode(sha256(convert_to(array_to_string(targets,','),'UTF8')),'hex');
  if p_key is null or p_audience is distinct from audience or cardinality(targets)=0 then
    return jsonb_build_object('owner',actor,'status',case when p_key is null then 'preview' else 'changed' end,
      'count',cardinality(targets),'audience',audience);
  end if;

  insert into lamthem.chat_broadcasts(job_id,client_key,body,audience,delivered)
    values(p_job,p_key,content,audience,cardinality(targets)) returning * into sent;
  insert into lamthem.chat_messages(invitation_id,sender_id,broadcast_id,body)
    select target,actor,sent.id,content from unnest(targets) target;
  return jsonb_build_object('owner',actor,'status','sent','count',sent.delivered);
end;
$$;

create function lamthem.chat_photo_path(p_actor uuid,p_invitation uuid,p_key uuid)
returns text language sql immutable strict set search_path = ''
return p_invitation::text||'/'||encode(sha256(convert_to(p_actor::text||':'||p_key::text,'UTF8')),'hex')||'.jpg';

create function lamthem.chat_photo_prepare(p_owner uuid,p_invitation uuid,p_key uuid,p_digest text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  message lamthem.chat_messages%rowtype;
  upload lamthem.chat_photo_uploads%rowtype;
begin
  if p_key is null or p_digest is null or p_digest !~ '^[a-f0-9]{64}$' then
    raise exception 'LAMTHEM_CHAT_PHOTO_INVALID' using errcode='22023';
  end if;
  perform lamthem.chat_member_lock(actor,p_invitation);
  select * into message from lamthem.chat_messages where invitation_id=p_invitation and sender_id=actor and client_key=p_key;
  if found then
    if message.photo_digest is distinct from p_digest then
      raise exception 'LAMTHEM_CHAT_KEY_CONFLICT' using errcode='22023';
    end if;
    return jsonb_build_object('owner',actor,'message',lamthem.chat_message_json(message,actor));
  end if;

  perform lamthem.chat_require_open(p_invitation);
  insert into lamthem.chat_photo_uploads(invitation_id,sender_id,client_key,digest) values(p_invitation,actor,p_key,p_digest)
    on conflict do nothing;
  select * into upload from lamthem.chat_photo_uploads where invitation_id=p_invitation and sender_id=actor and client_key=p_key;
  if upload.digest is distinct from p_digest or upload.discarded then
    raise exception 'LAMTHEM_CHAT_KEY_CONFLICT' using errcode='22023';
  end if;

  return jsonb_build_object('owner',actor,'path',lamthem.chat_photo_path(actor,p_invitation,p_key));
end;
$$;

create function lamthem.chat_photo_publish(p_actor uuid,p_invitation uuid,p_key uuid,p_digest text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  path text := lamthem.chat_photo_path(p_actor,p_invitation,p_key);
  message lamthem.chat_messages%rowtype;
  upload lamthem.chat_photo_uploads%rowtype;
  close_reason text;
begin
  perform lamthem.chat_member_lock(p_actor,p_invitation);
  select * into message from lamthem.chat_messages where invitation_id=p_invitation and sender_id=p_actor and client_key=p_key;
  if found then
    if message.photo_digest is distinct from p_digest then
      raise exception 'LAMTHEM_CHAT_KEY_CONFLICT' using errcode='22023';
    end if;
  else
    select * into upload from lamthem.chat_photo_uploads
      where invitation_id=p_invitation and sender_id=p_actor and client_key=p_key and digest=p_digest;
    if not found then raise exception 'LAMTHEM_CHAT_PHOTO_MISSING' using errcode='22023'; end if;

    select reason into close_reason from lamthem.chat_status(p_invitation,clock_timestamp());
    if upload.discarded or close_reason in ('cancelled','expired') then
      -- A discarded key can never publish, including when a concurrent upload still holds its ticket.
      update lamthem.chat_photo_uploads set discarded=true
        where invitation_id=p_invitation and sender_id=p_actor and client_key=p_key and not discarded;
      return jsonb_build_object('owner',p_actor,'discarded',true);
    end if;
    if close_reason is distinct from 'open' then
      raise exception 'LAMTHEM_CHAT_CLOSED' using errcode='P0001';
    end if;
    if not exists(select from storage.objects o where o.bucket_id='lamthem-chat-photos' and o.name=path
      and o.metadata->>'mimetype'='image/jpeg') then
      raise exception 'LAMTHEM_CHAT_PHOTO_MISSING' using errcode='22023';
    end if;

    insert into lamthem.chat_messages(invitation_id,sender_id,client_key,photo_path,photo_digest)
      values(p_invitation,p_actor,p_key,path,p_digest) returning * into message;

    delete from lamthem.chat_photo_uploads where invitation_id=p_invitation and sender_id=p_actor and client_key=p_key;
  end if;
  return jsonb_build_object('owner',p_actor,'message',lamthem.chat_message_json(message,p_actor));
end;
$$;

create function lamthem.chat_photo_location(p_owner uuid,p_invitation uuid,p_message bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  path text;
begin
  perform lamthem.chat_participant(actor,p_invitation);
  select photo_path into path from lamthem.chat_messages where invitation_id=p_invitation and id=p_message;
  if path is null then raise exception 'LAMTHEM_CHAT_FORBIDDEN' using errcode='42501'; end if;
  return jsonb_build_object('owner',actor,'path',path);
end;
$$;

-- Private account channels serve both the active conversation and the unread indicator.
-- The database record stays authoritative. Broadcasts only carry an opaque change notification.
create function lamthem.broadcast_chat_message()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  recipients lamthem.chat_threads%rowtype;
begin
  select * into strict recipients from lamthem.chat_threads where invitation_id=new.invitation_id;
  perform realtime.send(jsonb_build_object('invitation',new.invitation_id,'id',new.id::text,'incoming',new.sender_id<>recipients.requester_id),
    'message','lamthem-chat-user:'||recipients.requester_id,true);
  perform realtime.send(jsonb_build_object('invitation',new.invitation_id,'id',new.id::text,'incoming',new.sender_id<>recipients.worker_id),
    'message','lamthem-chat-user:'||recipients.worker_id,true);
  return new;
end;
$$;

create trigger lamthem_broadcast_chat_message after insert on lamthem.chat_messages
  for each row execute function lamthem.broadcast_chat_message();

create function public.lamthem_chat_history(p_owner uuid,p_invitation uuid,p_before bigint default null,p_after bigint default null)
returns jsonb language sql stable security invoker set search_path = ''
return lamthem.chat_history(p_owner,p_invitation,p_before,p_after);

create function public.lamthem_chat_send_text(p_owner uuid,p_invitation uuid,p_key uuid,p_body text)
returns jsonb language sql security invoker set search_path = ''
return lamthem.chat_send_text(p_owner,p_invitation,p_key,p_body);

create function public.lamthem_chat_mark_read(p_owner uuid,p_invitation uuid,p_last bigint)
returns jsonb language sql security invoker set search_path = ''
return lamthem.chat_mark_read(p_owner,p_invitation,p_last);

create function public.lamthem_chat_unread(p_owner uuid)
returns jsonb language sql stable security invoker set search_path = ''
return lamthem.chat_unread(p_owner);

create function public.lamthem_chat_broadcast(p_owner uuid,p_job uuid,p_key uuid default null,p_body text default null,p_audience text default null)
returns jsonb language sql security invoker set search_path = ''
return lamthem.chat_broadcast(p_owner,p_job,p_key,p_body,p_audience);

create function public.lamthem_chat_photo_prepare(p_owner uuid,p_invitation uuid,p_key uuid,p_digest text)
returns jsonb language sql security invoker set search_path = ''
return lamthem.chat_photo_prepare(p_owner,p_invitation,p_key,p_digest);

create function public.lamthem_chat_photo_location(p_owner uuid,p_invitation uuid,p_message bigint)
returns jsonb language sql stable security invoker set search_path = ''
return lamthem.chat_photo_location(p_owner,p_invitation,p_message);

create function public.lamthem_chat_photo_publish(p_actor uuid,p_invitation uuid,p_key uuid,p_digest text)
returns jsonb language sql security invoker set search_path = ''
return lamthem.chat_photo_publish(p_actor,p_invitation,p_key,p_digest);

revoke all on function lamthem.stage_chat_thread(),lamthem.chat_participant(uuid,uuid),lamthem.chat_member_lock(uuid,uuid),
  lamthem.chat_status(uuid,timestamptz),lamthem.chat_require_open(uuid),lamthem.chat_text(text),
  lamthem.chat_message_json(lamthem.chat_messages,uuid),lamthem.chat_audience(uuid,timestamptz),
  lamthem.chat_photo_path(uuid,uuid,uuid),lamthem.broadcast_chat_message(),
  lamthem.chat_history(uuid,uuid,bigint,bigint),lamthem.chat_send_text(uuid,uuid,uuid,text),
  lamthem.chat_mark_read(uuid,uuid,bigint),lamthem.chat_unread(uuid),lamthem.chat_broadcast(uuid,uuid,uuid,text,text),
  lamthem.chat_photo_prepare(uuid,uuid,uuid,text),lamthem.chat_photo_location(uuid,uuid,bigint),lamthem.chat_photo_publish(uuid,uuid,uuid,text),
  public.lamthem_chat_history(uuid,uuid,bigint,bigint),public.lamthem_chat_send_text(uuid,uuid,uuid,text),
  public.lamthem_chat_mark_read(uuid,uuid,bigint),public.lamthem_chat_unread(uuid),
  public.lamthem_chat_broadcast(uuid,uuid,uuid,text,text),public.lamthem_chat_photo_prepare(uuid,uuid,uuid,text),
  public.lamthem_chat_photo_location(uuid,uuid,bigint),public.lamthem_chat_photo_publish(uuid,uuid,uuid,text)
  from public,anon,authenticated,service_role;

grant execute on function lamthem.chat_history(uuid,uuid,bigint,bigint),lamthem.chat_send_text(uuid,uuid,uuid,text),
  lamthem.chat_mark_read(uuid,uuid,bigint),lamthem.chat_unread(uuid),lamthem.chat_broadcast(uuid,uuid,uuid,text,text),
  lamthem.chat_photo_prepare(uuid,uuid,uuid,text),lamthem.chat_photo_location(uuid,uuid,bigint),
  public.lamthem_chat_history(uuid,uuid,bigint,bigint),public.lamthem_chat_send_text(uuid,uuid,uuid,text),
  public.lamthem_chat_mark_read(uuid,uuid,bigint),public.lamthem_chat_unread(uuid),
  public.lamthem_chat_broadcast(uuid,uuid,uuid,text,text),public.lamthem_chat_photo_prepare(uuid,uuid,uuid,text),
  public.lamthem_chat_photo_location(uuid,uuid,bigint) to authenticated;

grant execute on function lamthem.chat_photo_publish(uuid,uuid,uuid,text),
  public.lamthem_chat_photo_publish(uuid,uuid,uuid,text) to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
  values('lamthem-chat-photos','lamthem-chat-photos',false,491520,array['image/jpeg']);

-- Acquire only the needed locks and fail as a unit if any service is busy.
lock table only lamthem.recruitment_assignments in share row exclusive mode nowait;
lock table only storage.objects,realtime.messages in access exclusive mode nowait;

create trigger lamthem_stage_chat_thread after insert on lamthem.recruitment_assignments
  for each row execute function lamthem.stage_chat_thread();

insert into lamthem.chat_threads(invitation_id,requester_id,worker_id)
  select i.id,j.requester_id,i.worker_id from lamthem.recruitment_assignments a
  join lamthem.invitations i on i.id=a.invitation_id and i.state='accepted'
  join lamthem.jobs j on j.id=i.job_id;

-- App roles cannot read or sign this bucket directly, even under a future permissive policy.
create policy lamthem_chat_private_bucket on storage.objects as restrictive for all to anon,authenticated
  using (bucket_id is distinct from 'lamthem-chat-photos')
  with check (bucket_id is distinct from 'lamthem-chat-photos');

create policy lamthem_chat_receive on realtime.messages for select to authenticated
  using (extension='broadcast' and topic=(select realtime.topic()) and topic='lamthem-chat-user:'||(select auth.uid())::text
    and (select coalesce(auth.jwt()->>'is_anonymous','false')<>'true'));

create policy lamthem_chat_own_channel on realtime.messages as restrictive for select to anon,authenticated
  using (coalesce(topic,(select realtime.topic()),'') not like 'lamthem-chat-user:%'
    or (extension='broadcast' and topic=(select realtime.topic()) and topic='lamthem-chat-user:'||(select auth.uid())::text
      and (select coalesce(auth.jwt()->>'is_anonymous','false')<>'true')));

create policy lamthem_chat_server_events on realtime.messages as restrictive for insert to anon,authenticated
  with check (coalesce(topic,(select realtime.topic()),'') not like 'lamthem-chat-user:%');

commit;
