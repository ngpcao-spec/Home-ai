begin;

set local lock_timeout = '2s';

-- Project a single eligible candidate for the caller's own recruitment.
create function public.lamthem_match_worker_profile(p_owner uuid, p_job_id uuid, p_candidate text,
  p_radius text, p_mode text, p_expand boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  snapshot jsonb;
  candidate jsonb;
  worker uuid;
  activities jsonb;
  completed_count bigint;
  response jsonb := jsonb_build_object('owner',actor,'status','unavailable');
begin
  if p_job_id is null or p_candidate is null or p_candidate !~ '^[0-9a-f]{64}$'
    or p_mode is null or p_mode not in ('manual','auto','favorites') or p_expand is null
    or (p_expand and p_mode <> 'favorites') then
    raise exception using errcode = '22023', message = 'LAMTHEM_MATCH_PROFILE_INVALID';
  end if;

  snapshot := lamthem.match_snapshot(actor,p_job_id,p_radius,p_mode,p_expand,statement_timestamp());
  if snapshot->>'status' <> 'ok' or exists (
    select from lamthem.invitation_recruitments ir where ir.job_id=p_job_id and ir.stopped_at is not null
  ) then return response; end if;

  select item into candidate from jsonb_array_elements(snapshot->'candidates') item where item->>'id'=p_candidate;
  if not found then return response; end if;

  select w.worker_id into strict worker
    from lamthem.jobs j join lamthem.worker_activities w on w.activity_id=j.activity_id and w.active
    where j.id=p_job_id and lamthem.match_candidate_key(j.id,w.worker_id)=p_candidate;

  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'label', a.name_vi, 'category', c.code,
    -- Only a structured duration or an explicit lack of experience is suitable for this projection.
    'experience', case when btrim(w.experience) ~*
      '^((có )?[1-9][0-9]? (năm|tháng)( kinh nghiệm)?|chưa có kinh nghiệm)$' then btrim(w.experience) end
  )) order by (a.id=j.activity_id) desc,c.sort_order,a.sort_order), '[]'::jsonb)
  into activities
  from lamthem.worker_activities w
  join lamthem.activities a on a.id=w.activity_id and a.active
  join lamthem.categories c on c.id=a.category_id and c.active
  cross join lamthem.jobs j
  where w.worker_id=worker and w.active and j.id=p_job_id;

  select count(distinct i.job_id) into completed_count
    from lamthem.invitations i
    join lamthem.recruitment_assignments ra on ra.invitation_id=i.id
    where i.worker_id=worker and i.state='accepted' and ra.work_confirmed_at is not null
      and ra.cancelled_at is null and not lamthem.admin_is_recipe(i.job_id);

  return jsonb_build_object('owner',actor,'status','ok','profile',jsonb_build_object(
    'id',p_candidate,'name',candidate->>'name',
    'avatar',case when candidate->>'avatar' ~ '^https://lh[3-6][.]googleusercontent[.]com/[^[:space:]]+$'
      then candidate->>'avatar' end,
    'rating',candidate->'rating','review_count',candidate->'review_count',
    'distance_m',candidate->'distance_m','favorite',candidate->'favorite',
    'activities',activities,'completed_count',completed_count,
    'selectable',p_mode <> 'auto' and (snapshot->>'remaining')::integer > 0 and not exists (
      select from lamthem.invitations i where i.job_id=p_job_id and i.worker_id=worker
    )
  ));
end;
$$;

revoke all on function public.lamthem_match_worker_profile(uuid,uuid,text,text,text,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.lamthem_match_worker_profile(uuid,uuid,text,text,text,boolean) to authenticated;

commit;
