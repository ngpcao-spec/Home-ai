-- Exercise only the Phase 2 migration, with disposable users in an isolated database.
begin;

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
values
  ('d8e2cd16-6237-4f4b-84d5-c0a800010001', 'lamthem-phase2-client@example.invalid', '{"provider":"google"}',
   '{"full_name":"Tên Google ban đầu","picture":"https://lh3.googleusercontent.com/a/test","phone":"+84909999999"}'),
  ('d8e2cd16-6237-4f4b-84d5-c0a800010002', 'lamthem-phase2-provider@example.invalid', '{"provider":"google"}',
   '{"name":"Tài khoản đối tác","avatar_url":"https://untrusted.example.invalid/avatar","picture":"https://lh4.googleusercontent.com/a/test"}'),
  ('d8e2cd16-6237-4f4b-84d5-c0a800010003', 'lamthem-phase2-new@example.invalid', '{"provider":"google"}', '{}'),
  ('d8e2cd16-6237-4f4b-84d5-c0a800010004', 'lamthem-phase2-guest@example.invalid', '{}', '{}');

do $$
begin
  if exists (select 1 from lamthem.profiles where user_id::text like 'd8e2cd16-6237-4f4b-84d5-c0a80001000%') then
    raise exception 'Auth user creation eagerly created Làm Thêm profiles';
  end if;
  if has_function_privilege('anon', 'public.lamthem_get_profile()', 'EXECUTE')
    or has_function_privilege('service_role', 'public.lamthem_get_profile()', 'EXECUTE')
    or has_schema_privilege('anon', 'lamthem', 'USAGE') then
    raise exception 'Unexpected access outside authenticated';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'd8e2cd16-6237-4f4b-84d5-c0a800010001', true);
select set_config('request.jwt.claims', '{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800010001","user_metadata":{"full_name":"Tên Google ban đầu","picture":"https://lh3.googleusercontent.com/a/test","phone":"+84909999999","role":"admin"},"is_anonymous":false}', true);

do $$
declare
  own_id constant uuid := 'd8e2cd16-6237-4f4b-84d5-c0a800010001';
  other_id constant uuid := 'd8e2cd16-6237-4f4b-84d5-c0a800010002';
  profile jsonb;
begin
  profile := public.lamthem_get_profile();
  if profile ->> 'user_id' <> own_id::text
    or profile ->> 'display_name' <> 'Tên Google ban đầu'
    or profile ->> 'avatar_url' <> 'https://lh3.googleusercontent.com/a/test'
    or profile ->> 'radius_m' <> '5000'
    or profile ->> 'language' <> 'vi'
    or profile ->> 'profile_complete' <> 'false'
    or profile ->> 'phone' is not null
    or profile ->> 'city' is not null
    or profile ? 'role' then
    raise exception 'Invalid profile bootstrap: %', profile;
  end if;
  if profile is distinct from public.lamthem_get_profile() then
    raise exception 'Profile initialization is not idempotent';
  end if;

  profile := public.lamthem_update_profile(own_id, 1, 'Tên đã sửa', '090 123 45 67', 'Nha Trang', 'Lộc Thọ', 10000);
  if profile ->> 'version' <> '2'
    or profile ->> 'display_name' <> 'Tên đã sửa'
    or profile ->> 'phone' <> '+84901234567'
    or profile ->> 'area' <> 'Lộc Thọ'
    or profile ->> 'radius_m' <> '10000'
    or profile ->> 'profile_complete' <> 'true' then
    raise exception 'Profile or private contact did not persist: %', profile;
  end if;

  begin
    perform public.lamthem_update_profile(own_id, 1, 'Old version', null, null, null, 5000);
    raise exception 'Stale version allowed';
  exception when serialization_failure then null;
  end;
  begin
    perform public.lamthem_update_profile(own_id, 2, 'Invalid phone', '000', null, null, 5000);
    raise exception 'Invalid phone accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.lamthem_update_profile(own_id, 2, 'Invalid radius', null, null, null, 7000);
    raise exception 'Invalid radius accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.lamthem_update_profile(other_id, 2, 'Other user', null, null, null, 5000);
    raise exception 'Wrong expected owner accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into lamthem.profiles (user_id) values (own_id);
    raise exception 'Duplicate profile accepted';
  exception when unique_violation then null;
  end;
  begin
    update lamthem.profiles set version = 0 where user_id = own_id;
    raise exception 'Version could be edited directly';
  exception when insufficient_privilege then null;
  end;
  begin
    update lamthem.profiles set user_id = other_id where user_id = own_id;
    raise exception 'Profile ownership could be reassigned';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from lamthem.private_contacts where user_id = own_id;
    raise exception 'Private contact could be deleted directly';
  exception when insufficient_privilege then null;
  end;
  if public.lamthem_get_profile() is distinct from profile then
    raise exception 'Rejected operations modified the profile';
  end if;
end;
$$;

select set_config('request.jwt.claims', '{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800010001","user_metadata":{"full_name":"Nouveau nom Google","picture":"https://lh6.googleusercontent.com/new"},"is_anonymous":false}', true);
do $$
declare
  profile jsonb := public.lamthem_get_profile();
begin
  if profile ->> 'display_name' <> 'Tên đã sửa'
    or profile ->> 'avatar_url' <> 'https://lh3.googleusercontent.com/a/test'
    or profile ->> 'phone' <> '+84901234567' then
    raise exception 'Second Google login overwrote customization';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', 'd8e2cd16-6237-4f4b-84d5-c0a800010002', true);
select set_config('request.jwt.claims', '{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800010002","user_metadata":{"name":"Tài khoản đối tác","avatar_url":"https://untrusted.example.invalid/avatar","picture":"https://lh4.googleusercontent.com/a/test"},"is_anonymous":false}', true);

do $$
declare
  client_id constant uuid := 'd8e2cd16-6237-4f4b-84d5-c0a800010001';
  provider_id constant uuid := 'd8e2cd16-6237-4f4b-84d5-c0a800010002';
  profile jsonb := public.lamthem_get_profile();
begin
  if profile ->> 'user_id' <> provider_id::text or profile ->> 'avatar_url' <> 'https://lh4.googleusercontent.com/a/test' then
    raise exception 'Provider did not get a dedicated profile';
  end if;
  if exists (select 1 from lamthem.profiles where user_id = client_id)
    or exists (select 1 from lamthem.private_contacts where user_id = client_id) then
    raise exception 'Provider can read another profile or phone';
  end if;

  update lamthem.profiles set area = 'Foreign' where user_id = client_id;
  if found then raise exception 'Cross-account profile update succeeded'; end if;

  update lamthem.private_contacts set phone = '+84901111111' where user_id = client_id;
  if found then raise exception 'Cross-account contact update succeeded'; end if;

  begin
    insert into lamthem.profiles (user_id) values (client_id);
    raise exception 'Cross-account profile insert succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', 'd8e2cd16-6237-4f4b-84d5-c0a800010003', true);
select set_config('request.jwt.claims', '{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800010003","user_metadata":{},"is_anonymous":false}', true);
do $$
declare
  profile jsonb := public.lamthem_get_profile();
begin
  if profile ->> 'display_name' is not null or profile ->> 'avatar_url' is not null
    or profile ->> 'city' is not null or profile ->> 'area' is not null
    or profile ->> 'phone' is not null or profile ->> 'profile_complete' <> 'false' then
    raise exception 'Missing personal information was fabricated';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', 'd8e2cd16-6237-4f4b-84d5-c0a800010004', true);
select set_config('request.jwt.claims', '{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800010004","is_anonymous":true}', true);
do $$
begin
  begin
    perform public.lamthem_get_profile();
    raise exception 'Anonymous authentication can create a profile';
  exception when insufficient_privilege then null;
  end;
  if exists (select 1 from lamthem.profiles) then
    raise exception 'Anonymous authentication can read a profile';
  end if;
end;
$$;

reset role;
set local role anon;
do $$
begin
  begin
    perform public.lamthem_get_profile();
    raise exception 'Unauthenticated caller can execute RPC';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
delete from auth.users where id = 'd8e2cd16-6237-4f4b-84d5-c0a800010001';
do $$
begin
  if exists (select 1 from lamthem.profiles where user_id = 'd8e2cd16-6237-4f4b-84d5-c0a800010001')
    or exists (select 1 from lamthem.private_contacts where user_id = 'd8e2cd16-6237-4f4b-84d5-c0a800010001') then
    raise exception 'Deleting the Auth user did not remove the profile and private contact';
  end if;
end;
$$;

rollback;
