begin;

set local lock_timeout = '250ms';
set local statement_timeout = '5s';

lock table lamthem.live_availability in access exclusive mode nowait;
do $$
begin
  if to_regprocedure('lamthem.purge_expired_live_availability()') is not null then
    raise exception 'Roll back the Làm Thêm live availability cleanup first';
  end if;
  if exists (select 1 from lamthem.live_availability) then
    raise exception 'Làm Thêm live availability rows still exist';
  end if;
end $$;

drop function public.lamthem_set_live_availability(uuid, timestamptz, double precision, double precision, timestamptz);
drop function public.lamthem_get_live_availability(uuid);
lock table only lamthem.profiles in access exclusive mode nowait;
drop table lamthem.live_availability;

commit;
