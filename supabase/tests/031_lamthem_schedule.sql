-- Apply phases 2 through 4 to an isolated database before running with disposable identities.
begin;

insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
values ('d8e2cd16-6237-4f4b-84d5-c0a800040001', 'lamthem-phase4-a@example.invalid', '{"provider":"google"}', '{}'),
       ('d8e2cd16-6237-4f4b-84d5-c0a800040002', 'lamthem-phase4-b@example.invalid', '{"provider":"google"}', '{}');

insert into lamthem.profiles (user_id)
values ('d8e2cd16-6237-4f4b-84d5-c0a800040001'), ('d8e2cd16-6237-4f4b-84d5-c0a800040002');
set local role authenticated;
select set_config('request.jwt.claim.sub','d8e2cd16-6237-4f4b-84d5-c0a800040001',true);
select set_config('request.jwt.claims','{"sub":"d8e2cd16-6237-4f4b-84d5-c0a800040001","is_anonymous":false}',true);
do $$
declare
  a uuid := auth.uid();
  b uuid := 'd8e2cd16-6237-4f4b-84d5-c0a800040002';
  slots jsonb := '[{"start":"08:00","end":"12:00"}]';
begin
  perform public.lamthem_set_schedule(a,'1',null,slots);
  perform public.lamthem_set_schedule(a,'1',null,slots);
  if public.lamthem_get_schedule(a)#>'{rules,1}' is distinct from slots then raise exception 'weekly save'; end if;
  perform public.lamthem_set_schedule(a,'2099-12-15',null,'[]');
  if public.lamthem_get_schedule(a)#>'{rules,2099-12-15}' is distinct from '[]'::jsonb then raise exception 'block'; end if;
  perform public.lamthem_set_schedule(a,'2099-12-15','[]',null);
  if public.lamthem_get_schedule(a)#>'{rules,2099-12-15}' is not null then raise exception 'restore'; end if;
  begin
    perform public.lamthem_set_schedule(a,'1',null,null);
    raise exception 'stale write';
  exception when serialization_failure then null; end;
  begin
    perform public.lamthem_set_schedule(a,'2',null,slots || slots);
    raise exception 'overlap';
  exception when check_violation then null; end;
  if public.lamthem_get_schedule(b) is not null then raise exception 'foreign read'; end if;
  begin
    perform public.lamthem_set_schedule(b,'1',null,slots);
    raise exception 'foreign write';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
