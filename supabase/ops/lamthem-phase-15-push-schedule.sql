-- Run only after the controlled Web Push pilot has been validated for activation.
begin;
do $$
declare
  existing record;
begin
  if not exists (select from lamthem.push_settings where singleton and enabled and public_key is not null)
    or (select count(*) from lamthem.push_pilot_accounts)<>2 then
    raise exception 'LAMTHEM_PUSH_PILOT_INCOMPLETE';
  end if;
  select jobid,schedule,command,active into existing from cron.job where jobname='lamthem_web_push';
  if not found then
    perform cron.schedule('lamthem_web_push','20 seconds','select lamthem.push_wake()');
  elsif existing.schedule<>'20 seconds' or existing.command<>'select lamthem.push_wake()' then
    raise exception 'LAMTHEM_PUSH_EXISTING_CRON_MISMATCH';
  elsif not existing.active then
    perform cron.alter_job(existing.jobid::bigint,active=>true);
  end if;
end;
$$;
commit;
