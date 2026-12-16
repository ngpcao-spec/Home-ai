begin;

set local lock_timeout = '250ms';

lock table only lamthem.invitation_events, only lamthem.recruitment_assignments, only lamthem.invitations,
  only lamthem.invitation_waves, only lamthem.invitation_recruitments in access exclusive mode nowait;
lock table only lamthem.match_bookings in share mode nowait;

do $$
begin
  if exists (select from lamthem.invitation_recruitments) or exists (select from lamthem.match_bookings) then
    raise exception 'LAMTHEM_PHASE_7_HAS_DATA: keep invitations, assignments and bookings; use a forward correction';
  end if;
end;
$$;

drop function public.lamthem_invitation_notifications(uuid);
drop function public.lamthem_invitation_calendar(uuid,date,date);
drop function public.lamthem_invitation_inbox(uuid,boolean,uuid,uuid);
drop function public.lamthem_invitation_progress(uuid,uuid);
drop function public.lamthem_stop_recruitment(uuid,uuid);
drop function public.lamthem_respond_invitation(uuid,uuid,boolean);
drop function public.lamthem_invitation_wave(uuid,uuid,text,text,boolean,text[],text[],uuid);
drop function lamthem.invitation_notifications(uuid);
drop function lamthem.invitation_calendar(uuid,date,date);
drop function lamthem.invitation_inbox(uuid,boolean,uuid,uuid);
drop function lamthem.invitation_progress(uuid,uuid);
drop function lamthem.stop_recruitment(uuid,uuid);
drop function lamthem.respond_invitation(uuid,uuid,boolean);
drop function lamthem.invitation_wave(uuid,uuid,text,text,boolean,text[],text[],uuid);
drop function lamthem.invitation_item(lamthem.invitations,jsonb,text,boolean,timestamptz);
drop function lamthem.close_invitations(uuid,timestamptz);
drop function lamthem.invitation_preview_text(text,text);
drop function lamthem.invitation_terms(uuid);
drop function lamthem.invitation_deadline(timestamptz,timestamptz);
drop function lamthem.invitation_state(text,timestamptz,timestamptz);
drop table lamthem.invitation_events, lamthem.recruitment_assignments, lamthem.invitations,
  lamthem.invitation_waves, lamthem.invitation_recruitments;

commit;
