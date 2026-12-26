begin;

-- The authenticated Làm Thêm Edge passes the verified user ID. Only it can read object names.
create function public.lamthem_participant_photo_sources(p_actor uuid, p_refs text[])
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  photos jsonb;
begin
  if p_actor is null or coalesce(cardinality(p_refs), 0) not between 1 and 8
    or exists (
      select from unnest(p_refs) as target(ref)
      where target.ref is null or target.ref !~ '^(invitation:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|favorite:[0-9a-f]{64})$'
    ) then
    raise exception using errcode = '22023', message = 'LAMTHEM_PARTICIPANT_PHOTOS_INVALID';
  end if;

  with refs as (
    select distinct ref from unnest(p_refs) as target(ref)
  ), participants as (
    select r.ref, case when i.worker_id = p_actor then j.requester_id else i.worker_id end as person
    from refs r
    join lamthem.invitations i on i.id = case when left(r.ref, 11) = 'invitation:' then substr(r.ref, 12)::uuid end
    join lamthem.jobs j on j.id = i.job_id
    where p_actor in (i.worker_id, j.requester_id)

    union all

    select r.ref, f.worker_id as person
    from lamthem.match_favorites f
    join refs r on r.ref = 'favorite:' || lamthem.match_candidate_key(p_actor, f.worker_id)
    where f.requester_id = p_actor
  )
  select coalesce(jsonb_object_agg(p.ref, photo.name), '{}'::jsonb) into photos
  from participants p
  join storage.objects photo on photo.bucket_id = 'lamthem-profile-photos'
    and photo.name = p.person::text || '/photo.jpg' and photo.owner_id = p.person::text;
  return photos;
end;
$$;

revoke all on function public.lamthem_participant_photo_sources(uuid,text[])
  from public, anon, authenticated, service_role;
grant execute on function public.lamthem_participant_photo_sources(uuid,text[])
  to service_role;

commit;
