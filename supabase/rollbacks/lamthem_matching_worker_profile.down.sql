begin;

-- Publish the previous frontend first. This projection owns no application data.
drop function public.lamthem_match_worker_profile(uuid,uuid,text,text,text,boolean);

commit;
