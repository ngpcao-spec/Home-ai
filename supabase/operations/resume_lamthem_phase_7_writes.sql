begin;

set local lock_timeout = '250ms';

-- Restore the Phase 7 API grants after verifying the correction.
grant execute on function
  public.lamthem_invitation_wave(uuid,uuid,text,text,boolean,text[],text[],uuid),
  public.lamthem_respond_invitation(uuid,uuid,boolean),
  public.lamthem_stop_recruitment(uuid,uuid),
  lamthem.invitation_wave(uuid,uuid,text,text,boolean,text[],text[],uuid),
  lamthem.respond_invitation(uuid,uuid,boolean),
  lamthem.stop_recruitment(uuid,uuid)
  to authenticated;

commit;
