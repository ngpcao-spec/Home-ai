-- Disable the administration surface. Retain administrative journal entries, case history,
-- retention flags, moderation reports and all business records for diagnosis or redeployment.
begin;
set local lock_timeout='500ms';

revoke execute on function public.lamthem_admin_read(text,jsonb),
  public.lamthem_admin_write(text,uuid,jsonb,text,uuid),
  public.lamthem_admin_evidence_read(uuid,text,bigint),
  public.lamthem_admin_chat_asset(uuid,text,bigint) from authenticated;
delete from lamthem.admin_evidence_grants;
commit;
