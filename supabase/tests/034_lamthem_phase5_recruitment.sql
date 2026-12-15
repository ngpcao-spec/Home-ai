-- Run only in an isolated Supabase or PostgreSQL database after phases 2–5.
begin;

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
values
  ('5a8095d8-0bef-4c2f-b779-7cc5f32ea501', 'recruitment-test-1@example.invalid', '{"provider":"google"}', '{}'),
  ('5a8095d8-0bef-4c2f-b779-7cc5f32ea502', 'recruitment-test-2@example.invalid', '{"provider":"google"}', '{}');

insert into lamthem.profiles (user_id)
values ('5a8095d8-0bef-4c2f-b779-7cc5f32ea501'), ('5a8095d8-0bef-4c2f-b779-7cc5f32ea502');

do $$
begin
  if (
    select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'lamthem' and c.relname in ('jobs','job_slots','job_locations','request_assist_usage')
      and c.relrowsecurity and c.relforcerowsecurity
  ) <> 4 then raise exception 'RLS must be enabled and forced on all recruitment tables'; end if;
  if exists (
    select from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prosecdef
      and p.proname in ('lamthem_get_recruitment','lamthem_save_recruitment','lamthem_recruitment_catalogue',
        'lamthem_list_recruitment','lamthem_use_request_assist')
  ) then raise exception 'The exposed recruitment wrappers must use invoker privileges'; end if;
  if has_table_privilege('authenticated', 'lamthem.job_locations', 'SELECT')
    or has_table_privilege('authenticated', 'lamthem.jobs', 'UPDATE')
    or has_function_privilege('anon', 'public.lamthem_get_recruitment(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.lamthem_save_recruitment(uuid,uuid,integer,uuid,jsonb,boolean)', 'EXECUTE')
    or has_function_privilege('service_role', 'public.lamthem_save_recruitment(uuid,uuid,integer,uuid,jsonb,boolean)', 'EXECUTE') then
    raise exception 'Unnecessary recruitment privileges';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','5a8095d8-0bef-4c2f-b779-7cc5f32ea501',true),
  set_config('request.jwt.claims','{"sub":"5a8095d8-0bef-4c2f-b779-7cc5f32ea501","is_anonymous":false}',true);

do $$
declare
  actor uuid := auth.uid();
  work_id uuid := '5a8095d8-0bef-4c2f-b779-7cc5f32ea510';
  draft_key uuid := gen_random_uuid();
  confirm_key uuid := gen_random_uuid();
  tomorrow date := (statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date + 1;
  slots jsonb := jsonb_build_array(jsonb_build_object('day',tomorrow,'start','18:00','end','22:00'));
  draft jsonb := '{"description":"Cần 2 bạn phục vụ","duration_hint_minutes":180,"slots":[{"day":"","start":"","end":""}]}';
  valid jsonb := jsonb_build_object('description','Cần 2 bạn phục vụ','activity_code','restaurant_service',
    'headcount',2,'timing','planned','slots',slots,'address','PRIVATE_314','area','Nha Trang',
    'address_alias','Test Alias','pay_type','hourly','pay_vnd_per_person','35000','requirements','Đồng phục');
  saved jsonb;
  bad jsonb;
begin
  saved := public.lamthem_save_recruitment(actor,work_id,0,draft_key,draft,false);
  if saved->>'state' <> 'draft' or saved->>'pay_vnd_per_person' <> '' or saved->'slots' is distinct from draft->'slots'
    or saved->>'duration_hint_minutes' <> '180'
    or public.lamthem_save_recruitment(actor,work_id,0,draft_key,draft,false) <> saved then
    raise exception 'Incomplete draft and idempotent replay failed';
  end if;

  begin
    perform public.lamthem_save_recruitment(actor,work_id,1,gen_random_uuid(),valid || '{"timing":"instant"}',false);
    raise exception 'Tomorrow stored as immediate';
  exception when invalid_parameter_value then
    if sqlerrm <> 'LAMTHEM_RECRUITMENT_INSTANT_DATE' then raise; end if;
  end;
  foreach bad in array array[
    draft,
    valid || '{"timing":"instant"}',
    valid || '{"headcount":0}', valid || '{"headcount":2147483648}',
    valid || '{"pay_vnd_per_person":"-100"}', valid || '{"pay_vnd_per_person":"9223372036854775808"}',
    valid || '{"activity_code":"not_in_catalogue"}', valid || '{"address":{}}',
    valid || '{"slots":[{"day":"2026-02-30","start":"08:00","end":"10:00"}]}',
    valid || jsonb_build_object('slots', slots || jsonb_build_array(jsonb_build_object('day',tomorrow,'start','21:00','end','23:00'))),
    valid || jsonb_build_object('slots',jsonb_build_array(jsonb_build_object('day',tomorrow,'start','12:00','end','11:00')))
  ] loop
    begin
      perform public.lamthem_save_recruitment(actor,work_id,1,gen_random_uuid(),bad,true);
      raise exception 'Accepted invalid input';
    exception when invalid_parameter_value then null;
    end;
  end loop;

  saved := public.lamthem_save_recruitment(actor,work_id,1,confirm_key,valid,true);
  if saved->>'state' <> 'confirmed' or saved->>'duration_hint_minutes' is not null or (saved->>'revision')::integer <> 2 or saved->>'address' <> 'PRIVATE_314'
    or saved->>'requirements' <> 'Đồng phục'
    or saved->'totals' is distinct from '{"minutes":240, "per_person_vnd":"140000", "budget_vnd":"280000", "hourly_equivalent_vnd":"35000"}'::jsonb
    or public.lamthem_save_recruitment(actor,work_id,1,confirm_key,valid,true) <> saved then
    raise exception 'First confirmation or replay failed';
  end if;
  if public.lamthem_list_recruitment(actor,null,null)::text like '%PRIVATE_314%' then
    raise exception 'Summary contains a private address';
  end if;
  if jsonb_array_length(public.lamthem_recruitment_catalogue(actor)->'catalogue') <> 37 then
    raise exception 'Existing catalogue is incomplete';
  end if;
  if public.lamthem_recruitment_catalogue(actor)#>>'{locations,0,address}' <> 'PRIVATE_314' then
    raise exception 'Own alias was not returned';
  end if;
  begin
    perform public.lamthem_save_recruitment(actor,work_id,2,gen_random_uuid(),valid || '{"description":"Other"}',false);
    raise exception 'A confirmed request was changed';
  exception when serialization_failure then null;
  end;

  slots := jsonb_build_array(jsonb_build_object('day',tomorrow,'start','08:00','end','09:30'),
    jsonb_build_object('day',tomorrow,'start','23:00','end','00:00'),
    jsonb_build_object('day',tomorrow + 1,'start','00:00','end','00:30'));
  saved := public.lamthem_save_recruitment(actor,gen_random_uuid(),0,gen_random_uuid(),valid ||
    jsonb_build_object('slots',slots,'timing','planned','pay_type','fixed','pay_vnd_per_person','140000'),true);
  if saved->'totals' is distinct from '{"minutes":180, "per_person_vnd":"140000", "budget_vnd":"280000", "hourly_equivalent_vnd":"46667"}'::jsonb
  then raise exception 'Incorrect fixed amount or scheduling calculation'; end if;

  if not public.lamthem_use_request_assist(actor,2) or not public.lamthem_use_request_assist(actor,2)
    or public.lamthem_use_request_assist(actor,2) then raise exception 'Quota did not reserve atomically'; end if;
end;
$$;

select set_config('request.jwt.claim.sub','5a8095d8-0bef-4c2f-b779-7cc5f32ea502',true),
  set_config('request.jwt.claims','{"sub":"5a8095d8-0bef-4c2f-b779-7cc5f32ea502","is_anonymous":false}',true);

do $$
declare
  work_id uuid := '5a8095d8-0bef-4c2f-b779-7cc5f32ea510';
  actor uuid := auth.uid();
  victim uuid := '5a8095d8-0bef-4c2f-b779-7cc5f32ea501';
begin
  if public.lamthem_list_recruitment(actor,null,null)->'items' <> '[]'::jsonb
    or public.lamthem_recruitment_catalogue(actor)->'locations' <> '[]'::jsonb then
    raise exception 'A different account saw private data';
  end if;
  begin
    perform public.lamthem_get_recruitment(actor,work_id);
    raise exception 'Guessed request ID returned private data';
  exception when no_data_found then null;
  end;
  begin
    perform public.lamthem_list_recruitment(victim,null,null);
    raise exception 'Unexpected access to other owner';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.lamthem_save_recruitment(victim,work_id,2,gen_random_uuid(),'{}',false);
    raise exception 'Unexpected access with forged owner';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.lamthem_save_recruitment(actor,work_id,2,gen_random_uuid(),'{}',false);
    raise exception 'Guessed request ID permitted a mutation';
  exception when serialization_failure then null;
  end;
  begin
    perform 1 from lamthem.job_locations;
    raise exception 'Direct table read permitted';
  exception when insufficient_privilege then null;
  end;
  if not public.lamthem_use_request_assist(actor,2) then
    raise exception 'Accounts share a quota';
  end if;
end;
$$;

-- Temporary grants exercise the RLS policies independently of the RPC checks.
reset role;
grant select on lamthem.jobs, lamthem.job_slots, lamthem.job_locations, lamthem.request_assist_usage to authenticated;
set local role authenticated;
do $$
begin
  if exists (select from lamthem.jobs) or exists (select from lamthem.job_slots)
     or exists (select from lamthem.job_locations)
     or (select count(*) from lamthem.request_assist_usage) <> 1 then
    raise exception 'RLS did not isolate another account';
  end if;
end;
$$;

select set_config('request.jwt.claims','{"sub":"5a8095d8-0bef-4c2f-b779-7cc5f32ea502","is_anonymous":true}',true);
do $$
begin
  if exists (select from lamthem.request_assist_usage) then raise exception 'RLS permitted anonymous user'; end if;
  begin
    perform public.lamthem_list_recruitment(auth.uid(),null,null);
    raise exception 'Anonymous Supabase identity was admitted';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
