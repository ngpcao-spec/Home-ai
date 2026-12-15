-- Apply phases 2 and 3 to an isolated database before running with disposable identities.
begin;

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
values ('d8e2cd16-6237-4f4b-84d5-c0a800030001', 'lamthem-phase3-a@example.invalid', '{"provider":"google"}', '{}'),
       ('d8e2cd16-6237-4f4b-84d5-c0a800030002', 'lamthem-phase3-b@example.invalid', '{"provider":"google"}', '{}');

insert into lamthem.profiles (user_id)
values ('d8e2cd16-6237-4f4b-84d5-c0a800030001'), ('d8e2cd16-6237-4f4b-84d5-c0a800030002');

do $$
begin
  if (select count(*) from lamthem.categories) <> 13 or (select count(*) from lamthem.activities) <> 37 then
    raise exception 'The validated catalogue is incomplete';
  end if;
  if (select count(*) from pg_class where oid in (
        'lamthem.categories'::regclass, 'lamthem.activities'::regclass, 'lamthem.worker_activities'::regclass
      ) and relrowsecurity and relforcerowsecurity) <> 3
    or has_function_privilege('anon', 'public.lamthem_get_worker_activities(uuid)', 'EXECUTE')
    or has_function_privilege('service_role', 'public.lamthem_save_worker_activities(uuid,text,jsonb)', 'EXECUTE')
    or has_table_privilege('authenticated', 'lamthem.activities', 'INSERT,UPDATE,DELETE')
    or has_column_privilege('authenticated', 'lamthem.worker_activities', 'worker_id', 'UPDATE')
    or has_function_privilege('authenticated', 'lamthem.worker_activity_accepts_offer(boolean,boolean,bigint,bigint,integer)', 'EXECUTE') then
    raise exception 'Làm Thêm activity privileges are too broad';
  end if;
  if not lamthem.worker_activity_accepts_offer(true, true, null, 0)
    or not lamthem.worker_activity_accepts_offer(true, true, 30000, 30000)
    or lamthem.worker_activity_accepts_offer(true, true, 30000, 29999)
    or lamthem.worker_activity_accepts_offer(false, true, null, 30000)
    or lamthem.worker_activity_accepts_offer(true, false, null, 30000)
    or lamthem.worker_activity_accepts_offer(true, true, null, -1)
    or lamthem.worker_activity_accepts_offer(true, true, 30000, 110000, 240)
    or not lamthem.worker_activity_accepts_offer(true, true, 30000, 120000, 240) then
    raise exception 'Activity matching does not honor the active states or minimum';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'd8e2cd16-6237-4f4b-84d5-c0a800030001', true);
select set_config('request.jwt.claims', '{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800030001","is_anonymous":false}', true);

do $$
declare
  owner_id constant uuid := 'd8e2cd16-6237-4f4b-84d5-c0a800030001';
  restaurant_id uuid := (select id from lamthem.activities where code = 'restaurant_service');
  kitchen_id uuid := (select id from lamthem.activities where code = 'kitchen_help');
  original jsonb := public.lamthem_get_worker_activities(owner_id);
  choices jsonb;
  saved jsonb;
  changed jsonb;
  invalid jsonb;
begin
  if original -> 'activities' <> '[]'::jsonb or jsonb_array_length(original -> 'catalogue') <> 37 then
    raise exception 'Unexpected initial catalogue or selection';
  end if;
  choices := jsonb_build_array(
    jsonb_build_object('activity_id', restaurant_id, 'min_hourly_vnd', '30000', 'active', true),
    jsonb_build_object('activity_id', kitchen_id, 'min_hourly_vnd', null, 'active', true)
  );
  saved := public.lamthem_save_worker_activities(owner_id, original ->> 'revision', choices);
  if public.lamthem_get_worker_activities(owner_id) is distinct from saved
    or public.lamthem_save_worker_activities(owner_id, original ->> 'revision', choices) is distinct from saved
    or not exists (select 1 from lamthem.worker_activities where activity_id = kitchen_id and min_hourly_vnd is null)
    or not exists (select 1 from lamthem.worker_activities where activity_id = restaurant_id and min_hourly_vnd = 30000) then
    raise exception 'Multiple selections or safe retry failed';
  end if;

  for invalid in
    select val from (values
      (jsonb_set(choices, '{0,min_hourly_vnd}', '"-1"')),
      (jsonb_set(choices, '{0,min_hourly_vnd}', '"4.5"')),
      (jsonb_set(choices, '{0,min_hourly_vnd}', '"9223372036854775808"')),
      (jsonb_set(choices, '{0,active}', '"true"')),
      (choices || jsonb_build_array(choices -> 0)),
      (jsonb_set(choices, '{0,activity_id}', '"d8e2cd16-6237-4f4b-84d5-c0a8000300ff"'))
    ) as bad(val)
  loop
    begin
      perform public.lamthem_save_worker_activities(owner_id, saved ->> 'revision', invalid);
      raise exception 'Invalid activity selection was saved';
    exception when invalid_parameter_value then null;
    end;
  end loop;
  if public.lamthem_get_worker_activities(owner_id) is distinct from saved then
    raise exception 'A failed save changed the stored selection';
  end if;

  choices := jsonb_set(jsonb_set(choices, '{0,min_hourly_vnd}', '"45000"'), '{0,active}', 'false');
  changed := public.lamthem_save_worker_activities(owner_id, saved ->> 'revision', choices);
  if changed ->> 'revision' = saved ->> 'revision'
    or not exists (select 1 from lamthem.worker_activities where activity_id = restaurant_id and min_hourly_vnd = 45000 and not active) then
    raise exception 'Disabling or changing a rate did not persist';
  end if;
  begin
    perform public.lamthem_save_worker_activities(owner_id, saved ->> 'revision', '[]');
    raise exception 'An outdated save removed newer selections';
  exception when serialization_failure then null;
  end;
  perform public.lamthem_save_worker_activities(owner_id, changed ->> 'revision', choices - 1);
  if (select count(*) from lamthem.worker_activities) <> 1
    or exists (select 1 from lamthem.worker_activities where activity_id = kitchen_id) then
    raise exception 'Removing an activity did not persist';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', 'd8e2cd16-6237-4f4b-84d5-c0a800030002', true);
select set_config('request.jwt.claims', '{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800030002","is_anonymous":false}', true);
do $$
declare
  other_id constant uuid := 'd8e2cd16-6237-4f4b-84d5-c0a800030001';
  owner_id constant uuid := 'd8e2cd16-6237-4f4b-84d5-c0a800030002';
  restaurant_id uuid := (select id from lamthem.activities where code = 'restaurant_service');
  state jsonb := public.lamthem_get_worker_activities(owner_id);
begin
  if state -> 'activities' <> '[]'::jsonb or exists (select 1 from lamthem.worker_activities) then
    raise exception 'Another account can see saved activities';
  end if;
  update lamthem.worker_activities set min_hourly_vnd = 0 where worker_id = other_id;
  if found then raise exception 'Another account can change a rate'; end if;
  delete from lamthem.worker_activities where worker_id = other_id;
  if found then raise exception 'Another account can remove an activity'; end if;
  begin
    insert into lamthem.worker_activities (worker_id, activity_id) values (other_id, restaurant_id);
    raise exception 'Another account can add an activity';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.lamthem_get_worker_activities(other_id);
    raise exception 'RPC returned the wrong account';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.lamthem_save_worker_activities(other_id, state ->> 'revision', '[]');
    raise exception 'RPC accepted a different owner';
  exception when insufficient_privilege then null;
  end;
  state := public.lamthem_save_worker_activities(owner_id, state ->> 'revision',
    jsonb_build_array(jsonb_build_object('activity_id', restaurant_id, 'min_hourly_vnd', '0', 'active', true)));
  if not exists (select 1 from lamthem.worker_activities where activity_id = restaurant_id and min_hourly_vnd = 0) then
    raise exception 'An explicit zero was not preserved';
  end if;
end;
$$;

reset role;
update lamthem.activities set active = false where code = 'restaurant_service';
set local role authenticated;
select set_config('request.jwt.claim.sub', 'd8e2cd16-6237-4f4b-84d5-c0a800030001', true);
select set_config('request.jwt.claims', '{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800030001","is_anonymous":false}', true);
do $$
declare
  owner_id constant uuid := 'd8e2cd16-6237-4f4b-84d5-c0a800030001';
  state jsonb := public.lamthem_get_worker_activities(owner_id);
  restaurant_id uuid := (select id from lamthem.activities where code = 'restaurant_service');
begin
  if not (state -> 'catalogue' @> jsonb_build_array(jsonb_build_object('id', restaurant_id, 'available', false))) then
    raise exception 'The owner cannot manage a retired catalogue entry';
  end if;
  begin
    perform public.lamthem_save_worker_activities(owner_id, state ->> 'revision', jsonb_build_array(
      jsonb_build_object('activity_id', restaurant_id, 'min_hourly_vnd', null, 'active', true)));
    raise exception 'A retired catalogue entry could be activated';
  exception when invalid_parameter_value then null;
  end;
  perform public.lamthem_save_worker_activities(owner_id, state ->> 'revision', '[]');
  if exists (select 1 from lamthem.worker_activities) then raise exception 'Clear selection failed'; end if;
end;
$$;

select set_config('request.jwt.claims', '{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800030001","is_anonymous":true}', true);
do $$
begin
  if exists (select 1 from lamthem.categories) or exists (select 1 from lamthem.worker_activities) then
    raise exception 'An anonymous Auth session can see member data';
  end if;
  begin
    perform public.lamthem_get_worker_activities('d8e2cd16-6237-4f4b-84d5-c0a800030001');
    raise exception 'An anonymous Auth session can execute the catalogue RPC';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
delete from auth.users where id = 'd8e2cd16-6237-4f4b-84d5-c0a800030002';
do $$
begin
  if exists (select 1 from lamthem.worker_activities where worker_id = 'd8e2cd16-6237-4f4b-84d5-c0a800030002') then
    raise exception 'Deleting an Auth account left a worker activity behind';
  end if;
end;
$$;

rollback;
