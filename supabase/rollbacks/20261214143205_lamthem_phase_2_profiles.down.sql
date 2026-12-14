-- This rollback is for an empty deployment. Keep live profiles while disabling the
-- Làm Thêm app if users have already signed in. See docs/lamthem-phase-2.md.
begin;

set local lock_timeout = '250ms';
set local statement_timeout = '5s';
set local idle_in_transaction_session_timeout = '5s';

lock table only lamthem.profiles in access exclusive mode nowait;
lock table only lamthem.private_contacts in access exclusive mode nowait;
do $$
begin
  if exists (select 1 from lamthem.profiles) then
    raise exception 'Làm Thêm profiles exist. Stop and preserve the profile data before rolling back.';
  end if;
end;
$$;

drop function public.lamthem_update_profile(uuid, integer, text, text, text, text, integer);
drop function public.lamthem_get_profile();
drop function lamthem.read_own_profile();
drop table lamthem.private_contacts;
drop trigger lamthem_profile_version on lamthem.profiles;
drop function lamthem.advance_profile_version();

-- Dropping the foreign key's internal triggers requires this stronger Auth lock.
-- Abort immediately if Auth is in use. For a live app, disable the RPCs instead.
lock table only auth.users in access exclusive mode nowait;
drop table lamthem.profiles;
drop schema lamthem;

commit;
