begin;
set local lock_timeout = '250ms';

-- ISO weekday 1..7 or Vietnam date YYYY-MM-DD. An empty date overrides the week.
create function lamthem.valid_schedule_ranges(items jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  item jsonb;
  last_end text := '00:00';
  clock_pattern constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
  if jsonb_typeof(items) is distinct from 'array' then return false; end if;
  for item in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(item) <> 'object' then return false; end if;
    if item - 'start' - 'end' <> '{}'::jsonb
       or coalesce(item->>'start','') !~ clock_pattern
       or (coalesce(item->>'end','') !~ clock_pattern and coalesce(item->>'end','') <> '24:00')
       or item->>'start' < last_end or item->>'start' >= item->>'end'
    then return false; end if;
    last_end := item->>'end';
  end loop;
  return true;
end $$;

create table lamthem.schedule_rules (
  user_id uuid not null references lamthem.profiles(user_id) on delete cascade,
  day_key text not null check (case when day_key ~ '^[1-7]$' then true
    when day_key ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then day_key::date is not null else false end),
  slots jsonb not null check (lamthem.valid_schedule_ranges(slots)),
  primary key(user_id,day_key)
);
alter table lamthem.schedule_rules enable row level security;
alter table lamthem.schedule_rules force row level security;
create policy own_schedule on lamthem.schedule_rules for all to authenticated
  using (user_id = (select auth.uid()) and (select coalesce(auth.jwt()->>'is_anonymous','false')) = 'false');
revoke all on lamthem.schedule_rules from public,anon,authenticated,service_role;
grant select,insert,update(slots),delete on lamthem.schedule_rules to authenticated;

create function public.lamthem_get_schedule(p_owner uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('owner',p.user_id,'rules',coalesce((
    select jsonb_object_agg(day_key,slots) from lamthem.schedule_rules
    where user_id=p.user_id and (length(day_key)=1 or day_key >= to_char(now() at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD'))
  ),'{}'::jsonb))
  from lamthem.profiles p where p.user_id=p_owner and p_owner=auth.uid()
$$;

create function public.lamthem_set_schedule(p_owner uuid,p_day text,p_before jsonb,p_slots jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare prior jsonb;
begin
  perform 1 from lamthem.profiles where user_id=p_owner and p_owner=auth.uid() for update;
  if not found then raise insufficient_privilege; end if;
  if (case when length(p_day) = 1 then false else p_day::date < (now() at time zone 'Asia/Ho_Chi_Minh')::date end)
    then raise exception 'PAST_DAY'; end if;
  select slots into prior from lamthem.schedule_rules where user_id=p_owner and day_key=p_day;
  if prior is distinct from p_slots then
    if prior is distinct from p_before then raise exception 'STALE_SCHEDULE' using errcode='40001'; end if;
    if p_slots is null then
      delete from lamthem.schedule_rules where user_id=p_owner and day_key=p_day;
    else
      insert into lamthem.schedule_rules(user_id,day_key,slots) values(p_owner,p_day,p_slots)
      on conflict(user_id,day_key) do update set slots=excluded.slots;
    end if;
  end if;
  return public.lamthem_get_schedule(p_owner);
end $$;
revoke all on function lamthem.valid_schedule_ranges(jsonb), public.lamthem_get_schedule(uuid),
  public.lamthem_set_schedule(uuid,text,jsonb,jsonb) from public,anon,service_role;
grant execute on function lamthem.valid_schedule_ranges(jsonb), public.lamthem_get_schedule(uuid),
  public.lamthem_set_schedule(uuid,text,jsonb,jsonb) to authenticated;
commit;
