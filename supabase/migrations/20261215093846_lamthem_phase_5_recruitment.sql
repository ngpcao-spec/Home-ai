begin;

set local lock_timeout = '250ms';
set local statement_timeout = '5s';
set local idle_in_transaction_session_timeout = '5s';

create table lamthem.jobs (
  id uuid primary key,
  requester_id uuid not null,
  description text not null check (char_length(description) <= 450),
  activity_id uuid,
  headcount integer check (headcount > 0),
  timing text check (timing in ('instant', 'planned')),
  mode text check (mode in ('auto', 'manual', 'favorites')),
  pay_type text check (pay_type in ('hourly', 'fixed')),
  pay_vnd bigint check (pay_vnd > 0),
  requirements jsonb not null check (jsonb_typeof(requirements->'text') = 'string' and char_length(requirements->>'text') <= 1000),
  notes text not null check (char_length(notes) <= 1000),
  draft_slots jsonb not null check (jsonb_typeof(draft_slots) = 'array' and jsonb_array_length(draft_slots) > 0),
  duration_hint_minutes integer check (duration_hint_minutes > 0),
  state text not null check (state in ('draft', 'confirmed')),
  version integer not null check (version > 0),
  last_request_key uuid not null,
  last_request_hash bytea not null,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  unique (requester_id, last_request_key),
  check (state = 'draft' or (
    description <> '' and activity_id is not null and headcount is not null and
    timing is not null and pay_type is not null and pay_vnd is not null and duration_hint_minutes is null
  ))
);

create index lamthem_jobs_activity_idx on lamthem.jobs (activity_id);
create index lamthem_jobs_owner_state_idx on lamthem.jobs (requester_id, state);
create index lamthem_jobs_owner_updated_idx on lamthem.jobs (requester_id, updated_at desc, id desc);

create table lamthem.job_locations (
  job_id uuid primary key references lamthem.jobs(id) on delete cascade,
  area text not null check (char_length(area) <= 120),
  address_snapshot text not null check (char_length(address_snapshot) <= 240),
  alias text not null check (char_length(alias) <= 60)
);

create table lamthem.job_slots (
  job_id uuid not null references lamthem.jobs(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  primary key (job_id, starts_at)
);

create table lamthem.request_assist_usage (
  actor_id uuid primary key,
  local_day date not null,
  attempts integer not null check (attempts between 1 and 100)
);

alter table lamthem.jobs enable row level security;
alter table lamthem.jobs force row level security;
alter table lamthem.job_locations enable row level security;
alter table lamthem.job_locations force row level security;
alter table lamthem.job_slots enable row level security;
alter table lamthem.job_slots force row level security;
alter table lamthem.request_assist_usage enable row level security;
alter table lamthem.request_assist_usage force row level security;

create policy recruitment_own_jobs on lamthem.jobs for all to authenticated
  using (requester_id = (select auth.uid()) and (select coalesce(auth.jwt()->>'is_anonymous','false')) = 'false')
  with check (requester_id = (select auth.uid()) and (select coalesce(auth.jwt()->>'is_anonymous','false')) = 'false');
create policy recruitment_own_location on lamthem.job_locations for all to authenticated
  using (exists (select from lamthem.jobs j where j.id = job_id and j.requester_id = (select auth.uid())))
  with check (exists (select from lamthem.jobs j where j.id = job_id and j.requester_id = (select auth.uid())));
create policy recruitment_own_slots on lamthem.job_slots for all to authenticated
  using (exists (select from lamthem.jobs j where j.id = job_id and j.requester_id = (select auth.uid())))
  with check (exists (select from lamthem.jobs j where j.id = job_id and j.requester_id = (select auth.uid())));
create policy recruitment_own_usage on lamthem.request_assist_usage for all to authenticated
  using (actor_id = (select auth.uid()) and (select coalesce(auth.jwt()->>'is_anonymous','false')) = 'false')
  with check (actor_id = (select auth.uid()) and (select coalesce(auth.jwt()->>'is_anonymous','false')) = 'false');

-- Authenticated callers only have the RPCs. Direct mutations cannot bypass validation.
revoke all on lamthem.jobs, lamthem.job_locations, lamthem.job_slots, lamthem.request_assist_usage
  from public, anon, authenticated, service_role;

create function lamthem.recruitment_actor(p_owner uuid)
returns uuid language plpgsql stable security invoker set search_path = '' as $$
declare owner_id uuid := auth.uid();
begin
  if owner_id is null or owner_id is distinct from p_owner
     or coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' then
    raise exception using errcode = '42501', message = 'LAMTHEM_RECRUITMENT_DENIED';
  end if;
  return owner_id;
end;
$$;

create function lamthem.recruitment_catalogue(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare owner_id uuid := lamthem.recruitment_actor(p_owner);
begin
  return jsonb_build_object('owner', owner_id, 'catalogue', coalesce((
    select jsonb_agg(jsonb_build_object('code', a.code, 'label', a.name_vi, 'category', c.name_vi)
      order by c.sort_order, a.sort_order)
    from lamthem.activities a join lamthem.categories c on c.id = a.category_id
    where a.active and c.active
  ), '[]'::jsonb), 'locations', coalesce((
    select jsonb_agg(to_jsonb(recent) order by recent.alias)
    from (
      select distinct on (lower(l.alias)) l.alias, l.area, l.address_snapshot as address
      from lamthem.job_locations l join lamthem.jobs j on j.id = l.job_id
      where j.requester_id = owner_id and j.state = 'confirmed' and l.alias <> ''
      order by lower(l.alias), j.updated_at desc, j.id desc limit 30
    ) recent
  ), '[]'::jsonb));
end;
$$;

create function lamthem.list_recruitment(p_owner uuid, p_before timestamptz, p_before_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare owner_id uuid := lamthem.recruitment_actor(p_owner);
begin
  return jsonb_build_object('owner', owner_id, 'items', coalesce((
    select jsonb_agg(to_jsonb(summary) order by summary.updated_at desc, summary.id desc)
    from (
      select j.id, a.name_vi as activity, j.headcount, j.state, j.updated_at, j.timing
      from lamthem.jobs j left join lamthem.activities a on a.id = j.activity_id
      where j.requester_id = owner_id
        and (p_before is null or p_before_id is null or (j.updated_at, j.id) < (p_before, p_before_id))
      order by j.updated_at desc, j.id desc limit 20
    ) summary
  ), '[]'::jsonb));
end;
$$;

create function lamthem.get_recruitment(p_owner uuid, p_job_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  owner_id uuid := lamthem.recruitment_actor(p_owner);
  result jsonb;
begin
  select jsonb_build_object('owner', owner_id, 'id', j.id, 'state', j.state, 'revision', j.version,
    'description', j.description, 'activity_code', coalesce(a.code, ''), 'activity', coalesce(a.name_vi, ''),
    'headcount', coalesce(j.headcount::text, ''), 'timing', coalesce(j.timing, ''), 'slots', j.draft_slots,
    'address', l.address_snapshot, 'area', l.area, 'address_alias', l.alias,
    'pay_type', coalesce(j.pay_type, ''), 'pay_vnd_per_person', coalesce(j.pay_vnd::text, ''),
    'requirements', j.requirements->>'text', 'notes', j.notes, 'selection_mode', coalesce(j.mode, ''),
    'duration_hint_minutes', j.duration_hint_minutes,
    'totals', case when j.state = 'confirmed' then jsonb_build_object(
      'minutes', quote.minutes,
      'per_person_vnd', quote.per_person::text,
      'budget_vnd', (quote.per_person * j.headcount)::text,
      'hourly_equivalent_vnd', case when j.pay_type = 'hourly' then j.pay_vnd::text
        else round(j.pay_vnd::numeric * 60 / quote.minutes)::text end
    ) end)
  into result
  from lamthem.jobs j join lamthem.job_locations l on l.job_id = j.id
  left join lamthem.activities a on a.id = j.activity_id
  left join lateral (
    select duration.minutes, case when j.pay_type = 'hourly' then round(duration.minutes * j.pay_vnd::numeric / 60)
      else j.pay_vnd::numeric end as per_person
    from (select (sum(extract(epoch from s.ends_at - s.starts_at)) / 60)::int as minutes
      from lamthem.job_slots s where s.job_id = j.id) duration
  ) quote on j.state = 'confirmed'
  where j.id = p_job_id and j.requester_id = owner_id;
  if result is null then
    raise exception using errcode = 'P0002', message = 'LAMTHEM_RECRUITMENT_NOT_FOUND';
  end if;
  return result;
end;
$$;

create function lamthem.save_recruitment(
  p_owner uuid, p_job_id uuid, p_revision integer, p_key uuid, p_input jsonb, p_confirm boolean
)
returns jsonb language plpgsql security definer set search_path = '' as $$
<<input_data>>
declare
  owner_id uuid := lamthem.recruitment_actor(p_owner);
  existing lamthem.jobs%rowtype;
  digest bytea;
  activity_code text;
  activity_id uuid;
  description text;
  headcount_text text;
  timing text;
  mode text;
  pay_type text;
  pay_text text;
  duration_hint_text text;
  today_local date := (statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
  requirements text;
  notes text;
  address text;
  area text;
  alias text;
  slots jsonb;
  slot jsonb;
  slot_day text;
  slot_start text;
  slot_end text;
  starts_at timestamptz;
  ends_at timestamptz;
  start_list timestamptz[] := '{}';
  end_list timestamptz[] := '{}';
  next_state text := case when p_confirm then 'confirmed' else 'draft' end;
begin
  if p_job_id is null or p_key is null or p_revision is null or p_revision < 0 or p_confirm is null
     or jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text) > 262144 then
    raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_INVALID';
  end if;
  digest := sha256(convert_to(jsonb_build_array(p_input, p_confirm, p_revision)::text, 'UTF8'));

  if not pg_try_advisory_xact_lock(hashtextextended('lamthem.recruitment.' || p_job_id::text, 0)) then
    raise exception using errcode = '40001', message = 'LAMTHEM_RECRUITMENT_CONFLICT';
  end if;
  select * into existing from lamthem.jobs j where j.id = p_job_id and j.requester_id = owner_id;
  if existing.last_request_key = p_key and existing.last_request_hash = digest then
    return lamthem.get_recruitment(owner_id, p_job_id);
  end if;
  if p_revision <> coalesce(existing.version, 0) or existing.state = 'confirmed'
     or existing.last_request_key = p_key then
    raise exception using errcode = '40001', message = 'LAMTHEM_RECRUITMENT_CONFLICT';
  end if;

  description := trim(coalesce(p_input->>'description', ''));
  activity_code := nullif(p_input->>'activity_code', '');
  headcount_text := nullif(p_input->>'headcount', '');
  timing := nullif(p_input->>'timing', '');
  mode := nullif(p_input->>'selection_mode', '');
  pay_type := nullif(p_input->>'pay_type', '');
  pay_text := nullif(p_input->>'pay_vnd_per_person', '');
  duration_hint_text := case when not p_confirm then p_input->>'duration_hint_minutes' end;
  requirements := trim(coalesce(p_input->>'requirements', ''));
  notes := trim(coalesce(p_input->>'notes', ''));
  address := trim(coalesce(p_input->>'address', ''));
  area := trim(coalesce(p_input->>'area', ''));
  alias := trim(coalesce(p_input->>'address_alias', ''));
  slots := p_input->'slots';

  if exists (select from jsonb_each(p_input) as f(key,value)
    where key in ('description','activity_code','timing','selection_mode','pay_type','requirements','notes','address','area','address_alias')
       and jsonb_typeof(value) not in ('string','null'))
    or char_length(description) > 450 or char_length(requirements) > 1000 or char_length(notes) > 1000
    or char_length(address) > 240 or char_length(area) > 120 or char_length(alias) > 60
    or headcount_text !~ '^[1-9][0-9]{0,9}$' or pay_text !~ '^[1-9][0-9]{0,18}$'
    or duration_hint_text !~ '^[1-9][0-9]{0,9}$'
    or timing not in ('instant', 'planned') or pay_type not in ('hourly', 'fixed')
    or mode not in ('auto', 'manual', 'favorites')
    or jsonb_typeof(slots) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_INVALID';
  end if;
  if jsonb_array_length(slots) = 0 then
    raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_SLOTS';
  end if;

  if activity_code is not null then
    select a.id into activity_id from lamthem.activities a join lamthem.categories c on c.id = a.category_id
    where a.code = activity_code and a.active and c.active;
    if activity_id is null then
      raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_ACTIVITY';
    end if;
  end if;
  if p_confirm and (description = '' or activity_id is null or headcount_text is null
    or timing is null or pay_type is null or pay_text is null or address = '') then
    raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_INCOMPLETE';
  end if;

  for slot in select value from jsonb_array_elements(slots) loop
    if jsonb_typeof(slot) is distinct from 'object'
      or slot - 'day' - 'start' - 'end' <> '{}'::jsonb
      or exists (select from jsonb_each(slot) as f(key,value) where jsonb_typeof(value) <> 'string') then
      raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_SLOTS';
    end if;
    slot_day := nullif(slot->>'day', '');
    slot_start := nullif(slot->>'start', '');
    slot_end := nullif(slot->>'end', '');
    if slot_day !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
      or slot_start !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or slot_end !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or (p_confirm and (slot_day is null or slot_start is null or slot_end is null)) then
      raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_SLOTS';
    end if;
    -- The date cast also rejects nonexistent calendar days in incomplete drafts.
    perform slot_day::date;
    if slot_day::date <> today_local and timing = 'instant' then
      raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_INSTANT_DATE';
    end if;
    if slot_day is null or slot_start is null or slot_end is null then continue; end if;
    starts_at := (slot_day::date + slot_start::time) at time zone 'Asia/Ho_Chi_Minh';
    ends_at := (slot_day::date + slot_end::time
      + case when slot_end = '00:00' and slot_start <> '00:00' then interval '1 day' else interval '0' end)
      at time zone 'Asia/Ho_Chi_Minh';
    if ends_at <= starts_at or (p_confirm and starts_at < date_trunc('minute', statement_timestamp())) then
      raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_SLOTS';
    end if;
    start_list := array_append(start_list, starts_at);
    end_list := array_append(end_list, ends_at);
  end loop;

  if exists (
    select from (
      select s.start_at, lag(s.end_at) over (order by s.start_at, s.end_at) as previous_end
      from unnest(start_list, end_list) s(start_at, end_at)
    ) ranges where ranges.start_at < ranges.previous_end
  ) then
    raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_OVERLAP';
  end if;

  if existing.id is null then
    insert into lamthem.jobs (id, requester_id, description, activity_id, headcount, timing, mode, pay_type, pay_vnd,
      requirements, notes, draft_slots, duration_hint_minutes, state, version, last_request_key, last_request_hash)
    values (p_job_id, owner_id, description, activity_id, headcount_text::integer, timing, mode, pay_type, pay_text::bigint,
      jsonb_build_object('text', requirements), notes, slots, duration_hint_text::integer, next_state, 1, p_key, digest);
  else
    update lamthem.jobs j set (description, activity_id, headcount, timing, mode, pay_type, pay_vnd, requirements,
      notes, draft_slots, duration_hint_minutes, state, version, last_request_key, last_request_hash, updated_at) =
      (input_data.description, input_data.activity_id, headcount_text::integer, input_data.timing, input_data.mode,
        input_data.pay_type, pay_text::bigint, jsonb_build_object('text', input_data.requirements), input_data.notes, slots, duration_hint_text::integer, next_state,
        existing.version + 1, p_key, digest, statement_timestamp())
    where j.id = p_job_id and j.requester_id = owner_id;
  end if;
  insert into lamthem.job_locations (job_id, area, address_snapshot, alias) values (p_job_id, area, address, alias)
  on conflict (job_id) do update set (area, address_snapshot, alias) =
    (excluded.area, excluded.address_snapshot, excluded.alias);
  if p_confirm then
    insert into lamthem.job_slots (job_id, starts_at, ends_at)
    select p_job_id, s.start_at, s.end_at from unnest(start_list, end_list) s(start_at, end_at);
  end if;
  return lamthem.get_recruitment(owner_id, p_job_id);
exception
  when unique_violation then
    raise exception using errcode = '40001', message = 'LAMTHEM_RECRUITMENT_CONFLICT';
  when check_violation or foreign_key_violation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
    raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_INVALID';
end;
$$;

create function lamthem.use_request_assist(p_owner uuid, p_daily_limit integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := lamthem.recruitment_actor(p_owner);
  today_local date := (statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if p_daily_limit is null or p_daily_limit not between 1 and 100 then
    raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_INVALID';
  end if;
  insert into lamthem.request_assist_usage as usage (actor_id, local_day, attempts)
  values (owner_id, today_local, 1)
  on conflict (actor_id) do update set (local_day, attempts) =
    (excluded.local_day, case when usage.local_day = excluded.local_day then usage.attempts + 1 else 1 end)
  where usage.local_day < excluded.local_day
    or (usage.local_day = excluded.local_day and usage.attempts < p_daily_limit);
  return found;
end;
$$;

-- Privileged routines live in the private domain schema. The REST wrappers are invokers.
create function public.lamthem_recruitment_catalogue(p_owner uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.recruitment_catalogue(p_owner);
$$;

create function public.lamthem_list_recruitment(p_owner uuid, p_before timestamptz, p_before_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.list_recruitment(p_owner, p_before, p_before_id);
$$;

create function public.lamthem_get_recruitment(p_owner uuid, p_job_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.get_recruitment(p_owner, p_job_id);
$$;

create function public.lamthem_save_recruitment(p_owner uuid, p_job_id uuid, p_revision integer, p_key uuid, p_input jsonb, p_confirm boolean)
returns jsonb language sql security invoker set search_path = '' as $$
  select lamthem.save_recruitment(p_owner, p_job_id, p_revision, p_key, p_input, p_confirm);
$$;

create function public.lamthem_use_request_assist(p_owner uuid, p_daily_limit integer)
returns boolean language sql security invoker set search_path = '' as $$
  select lamthem.use_request_assist(p_owner, p_daily_limit);
$$;

revoke all on function lamthem.recruitment_actor(uuid) from public, anon, authenticated, service_role;
revoke all on function public.lamthem_recruitment_catalogue(uuid),
  lamthem.recruitment_catalogue(uuid),
  public.lamthem_list_recruitment(uuid, timestamptz, uuid),
  lamthem.list_recruitment(uuid, timestamptz, uuid),
  public.lamthem_get_recruitment(uuid, uuid),
  lamthem.get_recruitment(uuid, uuid),
  public.lamthem_save_recruitment(uuid, uuid, integer, uuid, jsonb, boolean),
  lamthem.save_recruitment(uuid, uuid, integer, uuid, jsonb, boolean),
  public.lamthem_use_request_assist(uuid, integer),
  lamthem.use_request_assist(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.lamthem_recruitment_catalogue(uuid),
  lamthem.recruitment_catalogue(uuid),
  public.lamthem_list_recruitment(uuid, timestamptz, uuid),
  lamthem.list_recruitment(uuid, timestamptz, uuid),
  public.lamthem_get_recruitment(uuid, uuid),
  lamthem.get_recruitment(uuid, uuid),
  public.lamthem_save_recruitment(uuid, uuid, integer, uuid, jsonb, boolean),
  lamthem.save_recruitment(uuid, uuid, integer, uuid, jsonb, boolean),
  public.lamthem_use_request_assist(uuid, integer),
  lamthem.use_request_assist(uuid, integer) to authenticated;

-- The only pre-existing relations referenced are Làm Thêm relations.
lock table lamthem.profiles, lamthem.activities in share row exclusive mode nowait;
alter table lamthem.jobs add constraint recruitment_owner_fk foreign key (requester_id) references lamthem.profiles(user_id);
alter table lamthem.jobs add constraint recruitment_activity_fk foreign key (activity_id) references lamthem.activities(id);
alter table lamthem.request_assist_usage add constraint recruitment_usage_owner_fk
  foreign key (actor_id) references lamthem.profiles(user_id) on delete cascade;

commit;
