-- Apply phases 2 through 4 to an isolated database before running with disposable identities.
begin;

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
values ('d8e2cd16-6237-4f4b-84d5-c0a800040001', 'lamthem-phase4-a@example.invalid', '{"provider":"google"}', '{}'),
       ('d8e2cd16-6237-4f4b-84d5-c0a800040002', 'lamthem-phase4-b@example.invalid', '{"provider":"google"}', '{}');

insert into lamthem.profiles (user_id)
values ('d8e2cd16-6237-4f4b-84d5-c0a800040001'), ('d8e2cd16-6237-4f4b-84d5-c0a800040002');

do $$
begin
  if not exists (
    select 1 from pg_class where oid = 'lamthem.schedule_rules'::regclass and relrowsecurity and relforcerowsecurity
  ) or has_function_privilege('anon', 'public.lamthem_get_schedule(uuid)', 'EXECUTE')
    or has_function_privilege('service_role', 'public.lamthem_set_schedule(uuid,text,jsonb,jsonb)', 'EXECUTE')
    or has_column_privilege('authenticated', 'lamthem.schedule_rules', 'user_id', 'UPDATE')
    or has_column_privilege('authenticated', 'lamthem.schedule_rules', 'day_key', 'UPDATE') then
    raise exception 'Unexpected schedule privileges';
  end if;
end;
$$;

set local role authenticated;
set local timezone = 'Pacific/Honolulu';
select set_config('request.jwt.claim.sub','d8e2cd16-6237-4f4b-84d5-c0a800040001',true);
select set_config('request.jwt.claims','{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800040001","is_anonymous":false}',true);
do $$
declare
  a uuid := auth.uid();
  b uuid := 'd8e2cd16-6237-4f4b-84d5-c0a800040002';
  slots jsonb := '[{"start":"08:00","end":"12:00"},{"start":"14:00","end":"24:00"}]';
  edited jsonb := '[{"start":"08:30","end":"11:00"}]';
  vietnam_today text := to_char(now() at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD');
  vietnam_yesterday text := to_char((now() at time zone 'Asia/Ho_Chi_Minh')::date - 1,'YYYY-MM-DD');
begin
  perform public.lamthem_set_schedule(a,'1',null,slots);
  perform public.lamthem_set_schedule(a,'1',null,slots);
  if public.lamthem_get_schedule(a)#>'{rules,1}' is distinct from slots then raise exception 'weekly save'; end if;
  perform public.lamthem_set_schedule(a,'1',slots,edited);
  if public.lamthem_get_schedule(a)#>'{rules,1}' is distinct from edited then raise exception 'weekly edit'; end if;
  perform public.lamthem_set_schedule(a,'1',edited,'[]');
  if public.lamthem_get_schedule(a)#>'{rules,1}' is not null then raise exception 'empty weekly rule'; end if;
  perform public.lamthem_set_schedule(a,'1',null,slots);

  perform public.lamthem_set_schedule(a,vietnam_today,null,edited);
  if public.lamthem_get_schedule(a) -> 'rules' -> vietnam_today is distinct from edited then raise exception 'dated hours'; end if;
  perform public.lamthem_set_schedule(a,vietnam_today,edited,'[]');
  if public.lamthem_get_schedule(a) -> 'rules' -> vietnam_today is distinct from '[]'::jsonb then raise exception 'block'; end if;
  perform public.lamthem_set_schedule(a,vietnam_today,'[]',null);
  if public.lamthem_get_schedule(a) -> 'rules' -> vietnam_today is not null then raise exception 'restore'; end if;
  if public.lamthem_get_schedule(a)#>'{rules,1}' is distinct from slots then raise exception 'dated edit affected the week'; end if;

  begin
    perform public.lamthem_set_schedule(a,vietnam_yesterday,null,'[]');
    raise exception 'past date stored';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.lamthem_set_schedule(a,'x',null,null);
    raise exception 'invalid weekday accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.lamthem_set_schedule(a,'1',null,null);
    raise exception 'stale write';
  exception when serialization_failure then null; end;
  begin
    perform public.lamthem_set_schedule(a,'2',null,slots || slots);
    raise exception 'overlap';
  exception when check_violation then null; end;
  begin
    perform public.lamthem_get_schedule(b);
    raise exception 'foreign read';
  exception when insufficient_privilege then null; end;
  begin
    perform public.lamthem_set_schedule(b,'1',null,slots);
    raise exception 'foreign write';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','d8e2cd16-6237-4f4b-84d5-c0a800040002',true);
select set_config('request.jwt.claims','{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800040002","is_anonymous":false}',true);
do $$
declare
  other_user constant uuid := 'd8e2cd16-6237-4f4b-84d5-c0a800040001';
begin
  if exists (select 1 from lamthem.schedule_rules) then raise exception 'another worker can read the schedule'; end if;
  update lamthem.schedule_rules set slots = '[]' where user_id = other_user;
  if found then raise exception 'another worker can change schedule rules'; end if;
  delete from lamthem.schedule_rules where user_id = other_user;
  if found then raise exception 'another worker can delete schedule rules'; end if;
  begin
    insert into lamthem.schedule_rules (user_id,day_key,slots)
      values (other_user,'2','[{"start":"08:00","end":"12:00"}]');
    raise exception 'another worker can add schedule rules';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claims','{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800040002","is_anonymous":true}',true);
do $$
begin
  begin
    perform public.lamthem_get_schedule(auth.uid());
    raise exception 'anonymous Auth identity can read a schedule';
  exception when insufficient_privilege then null; end;
  begin
    perform public.lamthem_set_schedule(auth.uid(),'1',null,null);
    raise exception 'anonymous Auth identity can save a schedule';
  exception when insufficient_privilege then null; end;
end;
$$;

rollback;
