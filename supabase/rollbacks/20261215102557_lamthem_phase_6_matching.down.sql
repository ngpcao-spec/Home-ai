begin;
set local lock_timeout = '250ms';

-- A corrective migration is required after legitimate data has been collected.
do $$
begin
  if exists (select from lamthem.match_reference_locations)
    or exists (select from lamthem.match_job_locations)
    or exists (select from lamthem.match_worker_status)
    or exists (select from lamthem.match_bookings)
    or exists (select from lamthem.match_favorites)
    or exists (select from lamthem.match_requirement_checks)
    or exists (select from lamthem.match_zones) then
    raise exception 'LAMTHEM_MATCHING_ROLLBACK_REQUIRES_EMPTY_TABLES';
  end if;
end $$;

drop function public.lamthem_match_snapshot(uuid,uuid,text,text,boolean);
drop function lamthem.match_snapshot(uuid,uuid,text,text,boolean,timestamptz);
drop function public.lamthem_set_match_favorite(uuid,uuid,text,boolean);
drop function public.lamthem_match_favorites(uuid);
drop function lamthem.set_match_favorite(uuid,uuid,text,boolean);
drop function lamthem.list_match_favorites(uuid);
drop function lamthem.match_candidate_key(uuid,uuid);
drop function public.lamthem_set_match_job_location(uuid,uuid,integer,double precision,double precision);
drop function lamthem.set_match_job_location(uuid,uuid,integer,double precision,double precision);
drop function public.lamthem_set_match_reference(uuid,text,double precision,double precision);
drop function public.lamthem_match_reference(uuid);
drop table lamthem.match_zones, lamthem.match_bookings, lamthem.match_favorites, lamthem.match_worker_status,
  lamthem.match_requirement_checks, lamthem.match_job_locations, lamthem.match_reference_locations;

commit;
