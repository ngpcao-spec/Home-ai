-- For an unused deployment. Revoke the two new RPC grants if selections must be kept.
begin;

set local lock_timeout = '250ms';
set local statement_timeout = '5s';
set local idle_in_transaction_session_timeout = '5s';

lock table only lamthem.worker_activities in access exclusive mode nowait;
do $$
begin
  if exists (select 1 from lamthem.worker_activities) then
    raise exception 'Làm Thêm worker activities exist. Preserve these selections before rolling back.';
  end if;
end;
$$;

drop function public.lamthem_save_worker_activities(uuid, text, jsonb);
drop function public.lamthem_get_worker_activities(uuid);
drop function lamthem.worker_activity_accepts_offer(boolean, boolean, bigint, bigint, integer);

lock table only lamthem.profiles in access exclusive mode nowait;
drop table lamthem.worker_activities;
drop table lamthem.activities;
drop table lamthem.categories;

commit;
