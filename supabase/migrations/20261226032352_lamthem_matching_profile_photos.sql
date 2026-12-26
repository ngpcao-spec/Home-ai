begin;

-- The matching Edge passes the requester from verified Auth, never from a client claim.
-- Object names stay in the service-only projection. The browser receives opaque candidate keys.
create function public.lamthem_match_photo_sources(p_actor uuid, p_job_id uuid,
  p_radius text, p_mode text, p_expand_favorites boolean, p_candidates text[])
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  snapshot jsonb;
  photos jsonb;
begin
  if coalesce(cardinality(p_candidates), 0) not between 1 and 8
    or exists (select from unnest(p_candidates) as candidate(id)
      where candidate.id is null or candidate.id !~ '^[0-9a-f]{64}$') then
    raise exception using errcode = '22023', message = 'LAMTHEM_MATCH_PHOTOS_INVALID';
  end if;

  snapshot := lamthem.match_snapshot(p_actor, p_job_id, p_radius, p_mode,
    p_expand_favorites, statement_timestamp());
  if snapshot->>'status' is distinct from 'ok' or exists (
    select from lamthem.invitation_recruitments ir where ir.job_id = p_job_id and ir.stopped_at is not null
  ) then
    return '{}'::jsonb;
  end if;

  with eligible as (
    select item->>'id' as id
    from jsonb_array_elements(snapshot->'candidates') item
    where item->>'id' = any(p_candidates)
  )
  select coalesce(jsonb_object_agg(eligible.id, photo.name), '{}'::jsonb) into photos
  from lamthem.jobs j
  join lamthem.worker_activities w on w.activity_id = j.activity_id and w.active
  join storage.objects photo on photo.bucket_id = 'lamthem-profile-photos'
    and photo.name = w.worker_id::text || '/photo.jpg' and photo.owner_id = w.worker_id::text
  join eligible on eligible.id = lamthem.match_candidate_key(j.id, w.worker_id)
  where j.id = p_job_id;
  return photos;
end;
$$;

revoke all on function public.lamthem_match_photo_sources(uuid,uuid,text,text,boolean,text[])
  from public, anon, authenticated, service_role;
grant execute on function public.lamthem_match_photo_sources(uuid,uuid,text,text,boolean,text[])
  to service_role;

commit;
