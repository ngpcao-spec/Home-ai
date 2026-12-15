begin;

set local lock_timeout = '250ms';
set local statement_timeout = '5s';

create table lamthem.live_availability (
  user_id uuid primary key,
  started_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > started_at),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  located_at timestamptz not null
);

alter table lamthem.live_availability enable row level security;
alter table lamthem.live_availability force row level security;
revoke all on lamthem.live_availability from public, anon, authenticated, service_role;
grant select, insert, delete on lamthem.live_availability to authenticated;
grant update (started_at, ends_at, latitude, longitude, located_at)
  on lamthem.live_availability to authenticated;

create policy own_live_availability on lamthem.live_availability for all to authenticated
  using (user_id = (select auth.uid()) and (select coalesce(auth.jwt()->>'is_anonymous', 'false')) = 'false')
  with check (user_id = (select auth.uid()) and (select coalesce(auth.jwt()->>'is_anonymous', 'false')) = 'false');

create function public.lamthem_get_live_availability(p_owner uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  expiry timestamptz;
begin
  if auth.uid() is null or p_owner is distinct from auth.uid()
    or coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'false' then
    raise exception 'LAMTHEM_AVAILABILITY_FORBIDDEN' using errcode = '42501';
  end if;

  select ends_at into expiry from lamthem.live_availability
    where user_id = p_owner and ends_at > statement_timestamp();
  return jsonb_build_object('owner', p_owner, 'until', expiry);
end;
$$;

create function public.lamthem_set_live_availability(
  p_owner uuid,
  p_until timestamptz,
  p_latitude double precision,
  p_longitude double precision,
  p_located_at timestamptz
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  moment timestamptz := statement_timestamp();
  midnight timestamptz := (
    ((moment at time zone 'Asia/Ho_Chi_Minh')::date + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh'
  );
begin
  if auth.uid() is null or p_owner is distinct from auth.uid()
    or coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'false' then
    raise exception 'LAMTHEM_AVAILABILITY_FORBIDDEN' using errcode = '42501';
  end if;

  perform 1 from lamthem.profiles where user_id = p_owner for update;
  if not found then
    raise exception 'LAMTHEM_PROFILE_REQUIRED' using errcode = '23503';
  end if;

  if p_until is null then
    if p_latitude is not null or p_longitude is not null or p_located_at is not null then
      raise exception 'LAMTHEM_INVALID_POSITION' using errcode = '22023';
    end if;
    delete from lamthem.live_availability where user_id = p_owner;
  else
    if p_until <= moment or p_until > midnight then
      raise exception 'LAMTHEM_INVALID_AVAILABILITY_END' using errcode = '22023';
    end if;
    if p_latitude is null or p_latitude not between -90 and 90
      or p_longitude is null or p_longitude not between -180 and 180
      or p_located_at is null or p_located_at not between moment - interval '2 minutes' and moment + interval '30 seconds' then
      raise exception 'LAMTHEM_INVALID_POSITION' using errcode = '22023';
    end if;
    insert into lamthem.live_availability (user_id, started_at, ends_at, latitude, longitude, located_at)
    values (p_owner, moment, p_until, p_latitude, p_longitude, p_located_at)
    on conflict (user_id) do update set started_at = excluded.started_at, ends_at = excluded.ends_at,
      latitude = excluded.latitude, longitude = excluded.longitude, located_at = excluded.located_at;
  end if;

  return jsonb_build_object('owner', p_owner, 'until', p_until);
end;
$$;

revoke execute on function public.lamthem_get_live_availability(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.lamthem_set_live_availability(uuid, timestamptz, double precision, double precision, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.lamthem_get_live_availability(uuid) to authenticated;
grant execute on function public.lamthem_set_live_availability(uuid, timestamptz, double precision, double precision, timestamptz)
  to authenticated;

lock table only lamthem.profiles in share row exclusive mode nowait;
alter table lamthem.live_availability add constraint live_availability_profile_fkey
  foreign key (user_id) references lamthem.profiles (user_id) on delete cascade;

commit;
