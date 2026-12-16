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
    or exists (select from lamthem.match_zones)
    or exists (select from lamthem.jobs j where j.timing = 'instant' and (
      select min(nullif(value->>'day','')) <> max(nullif(value->>'day','')) from jsonb_array_elements(j.draft_slots)
    )) then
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

do $rollback$
declare
  definition text := replace(pg_get_functiondef('lamthem.save_recruitment(uuid,uuid,integer,uuid,jsonb,boolean)'::regprocedure), E'\r\n', E'\n');
  old_check text := $old$    if slot_day::date <> today_local and timing = 'instant' then
      raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_INSTANT_DATE';
    end if;
$old$;
  date_cast text := E'    perform slot_day::date;\n';
  new_check text := $new$  if timing = 'instant' and (
    select min(nullif(value->>'day', '')) from jsonb_array_elements(slots)
  ) <> to_char(today_local, 'YYYY-MM-DD') then
    raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_INSTANT_DATE';
  end if;

$new$;
begin
  if length(definition) - length(replace(definition,new_check,'')) <> length(new_check)
     or length(definition) - length(replace(definition,date_cast,'')) <> length(date_cast) then
    raise exception 'LAMTHEM_RECRUITMENT_TIMING_BASELINE_CHANGED';
  end if;
  execute replace(replace(definition,new_check,''),date_cast,date_cast || old_check);
end $rollback$;

commit;
