begin;
set local lock_timeout = '250ms';
set local statement_timeout = '5s';

lock table lamthem.jobs in access exclusive mode nowait;
do $$
begin
  if exists (select from lamthem.jobs) then
    raise exception 'Làm Thêm contains recruitment records. Keep the migration and roll back the client and Edge function.';
  end if;
end;
$$;

drop function public.lamthem_use_request_assist(uuid, integer);
drop function public.lamthem_save_recruitment(uuid, uuid, integer, uuid, jsonb, boolean);
drop function public.lamthem_get_recruitment(uuid, uuid);
drop function public.lamthem_list_recruitment(uuid, timestamptz, uuid);
drop function public.lamthem_recruitment_catalogue(uuid);
drop function lamthem.use_request_assist(uuid, integer);
drop function lamthem.save_recruitment(uuid, uuid, integer, uuid, jsonb, boolean);
drop function lamthem.get_recruitment(uuid, uuid);
drop function lamthem.list_recruitment(uuid, timestamptz, uuid);
drop function lamthem.recruitment_catalogue(uuid);
drop function lamthem.recruitment_actor(uuid);
drop table lamthem.request_assist_usage, lamthem.job_slots, lamthem.job_locations, lamthem.jobs;
commit;
