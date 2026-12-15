-- Only remove an unused schedule deployment. Use the non-destructive procedure
-- in docs/lamthem-phase-4.md when workers already have schedule rules.
begin;

set local lock_timeout = '250ms';
set local statement_timeout = '5s';
set local idle_in_transaction_session_timeout = '5s';

lock table only lamthem.schedule_rules in access exclusive mode nowait;
do $$
begin
  if exists (select 1 from lamthem.schedule_rules) then
    raise exception 'Làm Thêm schedule rules exist. Keep these schedules when rolling back.';
  end if;
end;
$$;

drop function public.lamthem_set_schedule(uuid, text, jsonb, jsonb);
drop function public.lamthem_get_schedule(uuid);

lock table only lamthem.profiles in access exclusive mode nowait;
drop table lamthem.schedule_rules;
drop function lamthem.valid_schedule_ranges(jsonb);

commit;
