begin;

-- Saved needs are independent of jobs, invitations, reservations and notifications.
-- Only relative day offsets are stored. The existing save_recruitment RPC still
-- validates each concrete request, including its first day and activity.
create function lamthem.valid_saved_need(p_data jsonb)
returns boolean language plpgsql immutable strict set search_path = '' as $$
declare
  keys constant text[] := array['activity_code','headcount','timing','pattern','address','area','address_alias',
    'pay_type','pay_vnd_per_person','requirements','notes','selection_mode','radius_m','position'];
  item jsonb;
  position jsonb;
  day_number bigint;
  slot_start bigint;
  slot_end bigint;
  previous_end bigint := -1;
  first_slot boolean := true;
begin
  if jsonb_typeof(p_data) <> 'object' or octet_length(p_data::text) > 262144
    or not p_data ?& keys or p_data - keys <> '{}'::jsonb then
    return false;
  end if;
  if exists (select from jsonb_each(p_data) entry
    where entry.key <> all(array['headcount','radius_m','pattern','position']) and jsonb_typeof(entry.value) <> 'string')
    or p_data->>'activity_code' !~ '^[a-z][a-z0-9_]{0,79}$'
    or jsonb_typeof(p_data->'headcount') <> 'number' or p_data->>'headcount' !~ '^[1-9][0-9]{0,9}$'
    or (p_data->>'headcount')::numeric > 2147483647
    or p_data->>'timing' not in ('instant','planned')
    or char_length(btrim(p_data->>'address')) not between 1 and 240
    or char_length(p_data->>'area') > 120 or char_length(p_data->>'address_alias') > 60
    or p_data->>'pay_type' not in ('hourly','fixed')
    or p_data->>'pay_vnd_per_person' !~ '^[1-9][0-9]{0,18}$'
    or (p_data->>'pay_vnd_per_person')::numeric > 9223372036854775807
    or char_length(p_data->>'requirements') > 1000 or char_length(p_data->>'notes') > 1000
    or p_data->>'selection_mode' not in ('auto','manual','favorites')
    or jsonb_typeof(p_data->'radius_m') <> 'number'
    or p_data->>'radius_m' not in ('1000','3000','5000','10000','15000','20000')
    or jsonb_typeof(p_data->'pattern') <> 'array' then
    return false;
  end if;
  if jsonb_array_length(p_data->'pattern') = 0 then return false; end if;

  position := p_data->'position';
  if position <> 'null'::jsonb then
    if jsonb_typeof(position) <> 'object' or position - array['latitude','longitude'] <> '{}'::jsonb
      or jsonb_typeof(position->'latitude') is distinct from 'number'
      or jsonb_typeof(position->'longitude') is distinct from 'number' then
      return false;
    end if;
    if (position->>'latitude')::numeric not between -90 and 90
      or (position->>'longitude')::numeric not between -180 and 180 then
      return false;
    end if;
  end if;

  for item in select value from jsonb_array_elements(p_data->'pattern') loop
    if jsonb_typeof(item) <> 'object' or item - array['day_offset','start','end'] <> '{}'::jsonb
      or jsonb_typeof(item->'day_offset') is distinct from 'number'
      or jsonb_typeof(item->'start') is distinct from 'string'
      or jsonb_typeof(item->'end') is distinct from 'string'
      or item->>'day_offset' !~ '^(0|[1-9][0-9]{0,6})$'
      or item->>'start' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or item->>'end' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      return false;
    end if;
    day_number := (item->>'day_offset')::bigint;
    if (first_slot and day_number <> 0) or day_number >= 2921940 then return false; end if;
    slot_start := day_number * 86400 + extract(epoch from (item->>'start')::time)::bigint;
    slot_end := day_number * 86400 + extract(epoch from (item->>'end')::time)::bigint;
    if item->>'end' = '00:00' and slot_end < slot_start then slot_end := slot_end + 86400; end if;
    if slot_end <= slot_start or slot_start < previous_end then return false; end if;
    previous_end := slot_end;
    first_slot := false;
  end loop;

  return true;
exception when invalid_text_representation or numeric_value_out_of_range then
  return false;
end;
$$;

create table lamthem.saved_recruitment_needs (
  owner_id uuid not null references lamthem.profiles(user_id) on delete cascade,
  id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  revision integer not null default 1 check (revision > 0),
  template jsonb not null check (lamthem.valid_saved_need(template)),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  primary key (owner_id,id)
);
create unique index saved_recruitment_needs_name on lamthem.saved_recruitment_needs(owner_id,lower(name));
create index saved_recruitment_needs_page on lamthem.saved_recruitment_needs(owner_id,updated_at desc,id desc);
alter table lamthem.saved_recruitment_needs enable row level security;
alter table lamthem.saved_recruitment_needs force row level security;

create policy own_saved_recruitment_needs on lamthem.saved_recruitment_needs for all to authenticated
  using (owner_id = (select auth.uid()) and (select coalesce(auth.jwt()->>'is_anonymous','false')) = 'false')
  with check (owner_id = (select auth.uid()) and (select coalesce(auth.jwt()->>'is_anonymous','false')) = 'false');
revoke all on table lamthem.saved_recruitment_needs from public,anon,authenticated,service_role;

create function lamthem.saved_need_json(n lamthem.saved_recruitment_needs)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',n.id,'name',n.name,'revision',n.revision,'template',n.template,'updated_at',n.updated_at,
    'activity',(select a.name_vi from lamthem.activities a where a.code=n.template->>'activity_code'),
    'available',exists(select from lamthem.activities a join lamthem.categories c on c.id=a.category_id
      where a.code=n.template->>'activity_code' and a.active and c.active))
$$;

create function lamthem.list_saved_needs(p_owner uuid,p_before timestamptz,p_before_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  items jsonb;
begin
  select jsonb_agg(row.item order by row.updated_at desc,row.id desc) into items
  from (
    select n.id,n.updated_at,lamthem.saved_need_json(n) as item
    from lamthem.saved_recruitment_needs n
    where n.owner_id=actor and (p_before is null or p_before_id is null or (n.updated_at,n.id)<(p_before,p_before_id))
    order by n.updated_at desc,n.id desc limit 20
  ) as row;
  return jsonb_build_object('owner',actor,'items',coalesce(items,'[]'::jsonb));
end;
$$;

create function lamthem.save_need(p_owner uuid,p_id uuid,p_revision integer,p_name text,p_template jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  saved lamthem.saved_recruitment_needs;
  clean_name text := btrim(p_name);
begin
  if p_id is null or p_revision is null or p_revision < 0
    or clean_name is null or char_length(clean_name) not between 1 and 80
    or lamthem.valid_saved_need(p_template) is distinct from true then
    raise exception 'LAMTHEM_SAVED_NEED_INVALID' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('lamthem.saved_need.' || actor::text || ':' || p_id::text,0));
  select * into saved from lamthem.saved_recruitment_needs n where n.owner_id=actor and n.id=p_id;

  if saved.name=clean_name and saved.template=p_template then
    return jsonb_build_object('owner',actor,'item',lamthem.saved_need_json(saved));
  end if;
  if p_revision <> coalesce(saved.revision,0) then
    raise exception 'LAMTHEM_SAVED_NEED_CONFLICT' using errcode='40001';
  end if;
  if saved.template is distinct from p_template and not exists (
    select from lamthem.activities a join lamthem.categories c on c.id=a.category_id
    where a.code=p_template->>'activity_code' and a.active and c.active
  ) then
    raise exception 'LAMTHEM_SAVED_NEED_ACTIVITY' using errcode='22023';
  end if;

  if saved.id is null then
    insert into lamthem.saved_recruitment_needs(owner_id,id,name,template)
    values(actor,p_id,clean_name,p_template) returning * into saved;
  else
    update lamthem.saved_recruitment_needs n set name=clean_name,template=p_template,
      revision=n.revision+1,updated_at=statement_timestamp()
    where n.owner_id=actor and n.id=p_id returning * into saved;
  end if;
  return jsonb_build_object('owner',actor,'item',lamthem.saved_need_json(saved));
end;
$$;

create function lamthem.remove_need(p_owner uuid,p_id uuid,p_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  saved_revision integer;
begin
  if p_id is null or p_revision is null or p_revision < 1 then
    raise exception 'LAMTHEM_SAVED_NEED_INVALID' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('lamthem.saved_need.' || actor::text || ':' || p_id::text,0));
  select n.revision into saved_revision from lamthem.saved_recruitment_needs n where n.owner_id=actor and n.id=p_id;
  if saved_revision is not null and saved_revision<>p_revision then
    raise exception 'LAMTHEM_SAVED_NEED_CONFLICT' using errcode='40001';
  end if;
  delete from lamthem.saved_recruitment_needs n where n.owner_id=actor and n.id=p_id;
  return jsonb_build_object('owner',actor);
end;
$$;

create function public.lamthem_list_saved_needs(p_owner uuid,p_before timestamptz,p_before_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.list_saved_needs(p_owner,p_before,p_before_id)
$$;
create function public.lamthem_save_need(p_owner uuid,p_id uuid,p_revision integer,p_name text,p_template jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select lamthem.save_need(p_owner,p_id,p_revision,p_name,p_template)
$$;
create function public.lamthem_remove_need(p_owner uuid,p_id uuid,p_revision integer)
returns jsonb language sql security invoker set search_path = '' as $$
  select lamthem.remove_need(p_owner,p_id,p_revision)
$$;

revoke all on function lamthem.valid_saved_need(jsonb),lamthem.saved_need_json(lamthem.saved_recruitment_needs)
  from public,anon,authenticated,service_role;
revoke all on function lamthem.list_saved_needs(uuid,timestamptz,uuid),lamthem.save_need(uuid,uuid,integer,text,jsonb),
  lamthem.remove_need(uuid,uuid,integer),public.lamthem_list_saved_needs(uuid,timestamptz,uuid),
  public.lamthem_save_need(uuid,uuid,integer,text,jsonb),public.lamthem_remove_need(uuid,uuid,integer)
  from public,anon,authenticated,service_role;
grant execute on function lamthem.list_saved_needs(uuid,timestamptz,uuid),lamthem.save_need(uuid,uuid,integer,text,jsonb),
  lamthem.remove_need(uuid,uuid,integer),public.lamthem_list_saved_needs(uuid,timestamptz,uuid),
  public.lamthem_save_need(uuid,uuid,integer,text,jsonb),public.lamthem_remove_need(uuid,uuid,integer) to authenticated;

commit;
