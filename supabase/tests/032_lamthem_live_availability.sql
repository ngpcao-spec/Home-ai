-- Run with the Làm Thêm migrations in an isolated database.
begin;

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
values ('d8e2cd16-6237-4f4b-84d5-c0a800050001', 'lamthem-live-a@example.invalid', '{"provider":"google"}', '{}'),
       ('d8e2cd16-6237-4f4b-84d5-c0a800050002', 'lamthem-live-b@example.invalid', '{"provider":"google"}', '{}');
insert into lamthem.profiles (user_id)
values ('d8e2cd16-6237-4f4b-84d5-c0a800050001'), ('d8e2cd16-6237-4f4b-84d5-c0a800050002');

do $$
begin
  if has_function_privilege('anon', 'public.lamthem_get_live_availability(uuid)', 'EXECUTE')
    or has_function_privilege('service_role',
      'public.lamthem_set_live_availability(uuid,timestamptz,double precision,double precision,timestamptz)', 'EXECUTE') then
    raise exception 'Unexpected availability RPC privileges';
  end if;
end $$;

set local role authenticated;
set local timezone = 'Pacific/Honolulu';
select set_config('request.jwt.claim.sub','d8e2cd16-6237-4f4b-84d5-c0a800050001',true);
select set_config('request.jwt.claims','{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800050001","is_anonymous":false}',true);
do $$
declare
  owner uuid := auth.uid();
  other uuid := 'd8e2cd16-6237-4f4b-84d5-c0a800050002';
  moment timestamptz := statement_timestamp();
  midnight timestamptz := (((moment at time zone 'Asia/Ho_Chi_Minh')::date + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh');
  schedule_before jsonb := public.lamthem_get_schedule(owner);
  response jsonb;
begin
  if public.lamthem_get_live_availability(owner)->>'until' is not null then raise exception 'Unexpected initial availability'; end if;
  response := public.lamthem_set_live_availability(owner, midnight, 12.2, 109.2, moment);
  if (response->>'until')::timestamptz is distinct from midnight
    or response - 'until' - 'owner' <> '{}'::jsonb then raise exception 'Incorrect or oversized response'; end if;
  if public.lamthem_get_live_availability(owner) is distinct from response then raise exception 'Activation was not persisted'; end if;
  perform public.lamthem_set_live_availability(owner, midnight, 12.2, 109.2, moment);
  if public.lamthem_get_schedule(owner) is distinct from schedule_before then raise exception 'Activation changed the empty schedule'; end if;

  perform public.lamthem_set_schedule(owner, '6', null, '[{"start":"08:00","end":"12:00"}]');
  schedule_before := public.lamthem_get_schedule(owner);
  if public.lamthem_get_live_availability(owner) is distinct from response then raise exception 'Scheduling changed live availability'; end if;
  perform public.lamthem_set_live_availability(owner, null, null, null, null);
  if public.lamthem_get_live_availability(owner)->>'until' is not null
    or exists (select 1 from lamthem.live_availability where user_id = owner) then raise exception 'Stop retained the location'; end if;
  if public.lamthem_get_schedule(owner) is distinct from schedule_before then raise exception 'Stop changed the future schedule'; end if;
  perform public.lamthem_set_live_availability(owner, midnight, 12.2, 109.2, moment);

  begin
    perform public.lamthem_set_live_availability(owner, midnight + interval '1 second', 12.2, 109.2, moment);
    raise exception 'Availability beyond midnight was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.lamthem_set_live_availability(owner, moment, 12.2, 109.2, moment);
    raise exception 'Past availability was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.lamthem_set_live_availability(owner, midnight, 12.2, 109.2, moment - interval '5 minutes');
    raise exception 'Stale position was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.lamthem_set_live_availability(owner, midnight, 'NaN', 109.2, moment);
    raise exception 'Invalid coordinate was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.lamthem_get_live_availability(other);
    raise exception 'Foreign read was accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.lamthem_set_live_availability(other, null, null, null, null);
    raise exception 'Foreign write was accepted';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','d8e2cd16-6237-4f4b-84d5-c0a800050002',true);
select set_config('request.jwt.claims','{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800050002","is_anonymous":false}',true);
do $$
begin
  if exists (select 1 from lamthem.live_availability) then raise exception 'Foreign location is visible'; end if;
  delete from lamthem.live_availability;
  if found then raise exception 'Foreign availability can be stopped'; end if;
end $$;

reset role;
update lamthem.live_availability
  set started_at = now() - interval '2 hours', ends_at = now() - interval '1 hour';
set local role authenticated;
select set_config('request.jwt.claim.sub','d8e2cd16-6237-4f4b-84d5-c0a800050001',true);
select set_config('request.jwt.claims','{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800050001","is_anonymous":false}',true);
do $$
begin
  if public.lamthem_get_live_availability(auth.uid())->>'until' is not null then raise exception 'Expired availability is still active'; end if;
end $$;

select set_config('request.jwt.claims','{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800050001","is_anonymous":true}',true);
do $$
begin
  begin
    perform public.lamthem_get_live_availability(auth.uid());
    raise exception 'Anonymous authenticated identity can read availability';
  exception when insufficient_privilege then null; end;
end $$;

rollback;
