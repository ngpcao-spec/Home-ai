begin;

set local lock_timeout = '250ms';

-- Suspend future invitation writes while keeping progress, inbox and calendar readable.
revoke execute on function
  public.lamthem_invitation_wave(uuid,uuid,text,text,boolean,text[],text[],uuid),
  public.lamthem_respond_invitation(uuid,uuid,boolean),
  public.lamthem_stop_recruitment(uuid,uuid),
  lamthem.invitation_wave(uuid,uuid,text,text,boolean,text[],text[],uuid),
  lamthem.respond_invitation(uuid,uuid,boolean),
  lamthem.stop_recruitment(uuid,uuid)
  from authenticated;

commit;
