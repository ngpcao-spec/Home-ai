-- This rollback is for an empty deployment. Keep live profiles while disabling the
-- Làm Thêm app if users have already signed in. See docs/lamthem-phase-2.md.
begin;

lock table lamthem.profiles in access exclusive mode;
lock table lamthem.private_contacts in access exclusive mode;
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
drop table lamthem.profiles;
drop function lamthem.advance_profile_version();
drop schema lamthem;

commit;
