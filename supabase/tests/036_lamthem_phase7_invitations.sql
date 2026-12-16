begin;

do $$
declare
  moment constant timestamptz := '2027-01-04 16:00:00+07';
  tab text;
begin
  if lamthem.invitation_deadline(moment + interval '30 seconds',moment) <> moment + interval '30 seconds'
    or lamthem.invitation_deadline(moment + interval '59 minutes',moment) <> moment + interval '1 minute'
    or lamthem.invitation_deadline(moment + interval '1 hour',moment) <> moment + interval '3 minutes'
    or lamthem.invitation_deadline(moment + interval '6 hours',moment) <> moment + interval '3 minutes'
    or lamthem.invitation_deadline(moment + interval '6 hours 1 second',moment) <> moment + interval '10 minutes'
    or lamthem.invitation_deadline(moment + interval '24 hours',moment) <> moment + interval '10 minutes'
    or lamthem.invitation_deadline(moment + interval '24 hours 1 second',moment) <> moment + interval '30 minutes' then
    raise exception 'Unexpected invitation response deadline';
  end if;
  if lamthem.invitation_state('open',moment,moment) <> 'expired'
    or lamthem.invitation_state('open',moment + interval '1 second',moment) <> 'open'
    or lamthem.invitation_state('accepted',moment,moment) <> 'accepted' then
    raise exception 'Unexpected canonical invitation state';
  end if;
  foreach tab in array array['invitation_recruitments','invitation_waves','invitations','recruitment_assignments','invitation_events'] loop
    if not exists(select from pg_class where oid = to_regclass('lamthem.' || tab) and relrowsecurity and relforcerowsecurity)
      or has_table_privilege('anon','lamthem.' || tab,'select,insert,update,delete')
      or has_table_privilege('authenticated','lamthem.' || tab,'select,insert,update,delete')
      or has_table_privilege('service_role','lamthem.' || tab,'select,insert,update,delete') then
      raise exception 'Unexpected invitation table privileges: %',tab;
    end if;
  end loop;
  if has_function_privilege('anon','public.lamthem_respond_invitation(uuid,uuid,boolean)','execute')
    or has_function_privilege('service_role','public.lamthem_invitation_inbox(uuid,boolean,uuid,uuid)','execute')
    or has_function_privilege('authenticated','lamthem.invitation_terms(uuid)','execute')
    or not has_function_privilege('authenticated','public.lamthem_respond_invitation(uuid,uuid,boolean)','execute') then
    raise exception 'Unexpected invitation RPC privileges';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000900001',true);
select set_config('request.jwt.claims','{"is_anonymous":true}',true);
do $$
begin
  perform public.lamthem_invitation_notifications('00000000-0000-4000-8000-000000900001');
  raise exception 'Anonymous session was not rejected';
exception when insufficient_privilege then null;
end;
$$;

rollback;
