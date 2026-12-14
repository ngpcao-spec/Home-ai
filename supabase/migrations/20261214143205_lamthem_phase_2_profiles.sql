begin;

set local lock_timeout = '250ms';
set local statement_timeout = '5s';
set local idle_in_transaction_session_timeout = '5s';

create schema lamthem;

revoke all on schema lamthem from public, anon, authenticated, service_role;
grant usage on schema lamthem to authenticated;

create table lamthem.profiles (
  user_id uuid primary key,
  display_name text check (char_length(display_name) between 1 and 120),
  avatar_url text check (
    char_length(avatar_url) <= 1024
    and avatar_url ~ '^https://lh[3-6]\.googleusercontent\.com/[^[:space:]]+$'
  ),
  city text check (char_length(city) between 1 and 100),
  area text check (char_length(area) between 1 and 100),
  radius_m integer not null default 5000 check (radius_m in (1000, 3000, 5000, 10000, 15000, 20000)),
  language text not null default 'vi' check (language = 'vi'),
  profile_complete boolean generated always as (
    display_name is not null and city is not null and area is not null
  ) stored,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp()
);

-- The contact row is personal. Any future recruiter projection comes from profiles
-- and must explicitly select the approved display fields.
create table lamthem.private_contacts (
  user_id uuid primary key references lamthem.profiles (user_id) on delete cascade,
  phone text check (phone ~ '^[+][1-9][0-9]{7,14}$')
);

alter table lamthem.profiles enable row level security;
alter table lamthem.profiles force row level security;
alter table lamthem.private_contacts enable row level security;
alter table lamthem.private_contacts force row level security;

create policy own_profile on lamthem.profiles
  for all to authenticated
  using (
    user_id = (select auth.uid())
    and (select coalesce(auth.jwt() ->> 'is_anonymous', 'false')) = 'false'
  )
  with check (
    user_id = (select auth.uid())
    and (select coalesce(auth.jwt() ->> 'is_anonymous', 'false')) = 'false'
  );

create policy own_contact on lamthem.private_contacts
  for all to authenticated
  using (
    user_id = (select auth.uid())
    and (select coalesce(auth.jwt() ->> 'is_anonymous', 'false')) = 'false'
  )
  with check (
    user_id = (select auth.uid())
    and (select coalesce(auth.jwt() ->> 'is_anonymous', 'false')) = 'false'
  );

revoke all on lamthem.profiles, lamthem.private_contacts from public, anon, authenticated, service_role;
grant select (user_id, display_name, avatar_url, city, area, radius_m, language,
              profile_complete, version, created_at, updated_at) on lamthem.profiles to authenticated;
grant insert (user_id, display_name, avatar_url) on lamthem.profiles to authenticated;
grant update (display_name, city, area, radius_m) on lamthem.profiles to authenticated;
grant select (user_id, phone), insert (user_id, phone), update (phone)
  on lamthem.private_contacts to authenticated;

create function lamthem.advance_profile_version()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.version := old.version + 1;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

revoke all on function lamthem.advance_profile_version() from public, anon, authenticated, service_role;

create trigger lamthem_profile_version
  before update on lamthem.profiles
  for each row execute function lamthem.advance_profile_version();

create function lamthem.read_own_profile()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', p.user_id,
    'display_name', p.display_name,
    'avatar_url', p.avatar_url,
    'phone', c.phone,
    'city', p.city,
    'area', p.area,
    'radius_m', p.radius_m,
    'language', p.language,
    'profile_complete', p.profile_complete,
    'version', p.version,
    'created_at', p.created_at,
    'updated_at', p.updated_at
  )
  from lamthem.profiles as p
  left join lamthem.private_contacts as c on c.user_id = p.user_id
  where p.user_id = (select auth.uid());
$$;

revoke all on function lamthem.read_own_profile() from public, anon, authenticated, service_role;
grant execute on function lamthem.read_own_profile() to authenticated;

-- These two invoker RPCs are reachable through the existing public Data API.
-- The business schema itself stays off the list of exposed schemas.
create function public.lamthem_get_profile()
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  claims jsonb := auth.jwt();
  profile jsonb;
  metadata jsonb := claims -> 'user_metadata';
  saved_name text;
  saved_photo text;
begin
  if owner_id is null or coalesce(claims ->> 'is_anonymous', 'false') <> 'false' then
    raise exception using errcode = '42501', message = 'LAMTHEM_SIGN_IN_REQUIRED';
  end if;

  profile := lamthem.read_own_profile();
  if profile is not null then
    return profile;
  end if;

  -- User metadata can only seed display fields. It is never a source of rights.
  saved_name := coalesce(
    case when jsonb_typeof(metadata -> 'full_name') = 'string' then nullif(btrim(metadata ->> 'full_name'), '') end,
    case when jsonb_typeof(metadata -> 'name') = 'string' then nullif(btrim(metadata ->> 'name'), '') end
  );
  select val into saved_photo
  from (values (1, metadata ->> 'avatar_url'), (2, metadata ->> 'picture')) as candidates(priority, val)
  where char_length(val) <= 1024
    and val ~ '^https://lh[3-6]\.googleusercontent\.com/[^[:space:]]+$'
  order by priority limit 1;

  insert into lamthem.profiles (user_id, display_name, avatar_url)
  values (owner_id, left(saved_name, 120), saved_photo)
  on conflict (user_id) do nothing;

  return lamthem.read_own_profile();
end;
$$;

create function public.lamthem_update_profile(
  p_expected_user_id uuid,
  p_version integer,
  p_display_name text,
  p_phone text,
  p_city text,
  p_area text,
  p_radius_m integer
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  normalized_phone text := nullif(regexp_replace(p_phone, '[[:space:]().-]', '', 'g'), '');
begin
  if owner_id is null or owner_id is distinct from p_expected_user_id or coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'false' then
    raise exception using errcode = '42501', message = 'LAMTHEM_SIGN_IN_REQUIRED';
  end if;
  if normalized_phone ~ '^0[0-9]{9}$' then
    normalized_phone := '+84' || substring(normalized_phone from 2);
  end if;
  if normalized_phone is not null and normalized_phone !~ '^[+][1-9][0-9]{7,14}$' then
    raise exception using errcode = '22023', message = 'LAMTHEM_PHONE_INVALID';
  end if;

  update lamthem.profiles
  set display_name = nullif(btrim(p_display_name), ''),
      city = nullif(btrim(p_city), ''),
      area = nullif(btrim(p_area), ''),
      radius_m = p_radius_m
  where user_id = owner_id and version = p_version;

  if not found then
    raise exception using errcode = '40001', message = 'LAMTHEM_PROFILE_VERSION_CONFLICT';
  end if;

  if normalized_phone is not null then
    insert into lamthem.private_contacts (user_id, phone) values (owner_id, normalized_phone)
    on conflict (user_id) do update set phone = excluded.phone;
  else
    update lamthem.private_contacts set phone = null where user_id = owner_id;
  end if;

  return lamthem.read_own_profile();
end;
$$;

revoke all on function public.lamthem_get_profile() from public, anon, authenticated, service_role;
revoke all on function public.lamthem_update_profile(uuid, integer, text, text, text, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.lamthem_get_profile() to authenticated;
grant execute on function public.lamthem_update_profile(uuid, integer, text, text, text, text, integer)
  to authenticated;

-- PostgreSQL needs this lock on the shared Auth table to install the foreign key.
-- Keep these last so a conflict aborts the entire migration without queuing for Auth.
lock table only auth.users in share row exclusive mode nowait;
alter table lamthem.profiles add constraint profiles_user_id_fkey
  foreign key (user_id) references auth.users (id) on delete cascade;

commit;
