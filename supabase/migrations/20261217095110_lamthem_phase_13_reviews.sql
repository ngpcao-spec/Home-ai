begin;

set local lock_timeout = '250ms';

create table lamthem.reviews (
  invitation_id uuid not null references lamthem.recruitment_assignments(invitation_id),
  author_id uuid not null references lamthem.profiles(user_id),
  subject_id uuid not null references lamthem.profiles(user_id),
  subject_role text not null check (subject_role in ('worker','requester')),
  stars smallint not null check (stars between 1 and 5),
  submitted_at timestamptz not null,
  publish_at timestamptz not null check (publish_at >= submitted_at),
  primary key (invitation_id,author_id),
  unique (invitation_id,subject_role),
  check (author_id <> subject_id)
);

create index lamthem_review_subject_publication_idx
  on lamthem.reviews(subject_id,subject_role,publish_at) include (stars,invitation_id);

alter table lamthem.reviews enable row level security;
alter table lamthem.reviews force row level security;
revoke all on lamthem.reviews from public,anon,authenticated,service_role;

-- The financial closure of this assignment is the only window opener.
create view lamthem.review_assignments with (security_invoker=true) as
  select a.invitation_id,a.requester_id,a.worker_id,a.worker_name,a.requester_name,
    a.terms->>'activity' as activity,p.received_at as closed_at,
    p.received_at + interval '48 hours' as deadline
  from lamthem.payment_assignments a join lamthem.payments p on p.invitation_id=a.invitation_id
  where a.payable and not a.recipe and a.worker_id<>a.requester_id
    and p.received_at is not null and p.issue_at is null and p.amount_vnd=a.planned_vnd
    and p.received_by=a.worker_id and p.declared_by=a.requester_id;
revoke all on lamthem.review_assignments from public,anon,authenticated,service_role;

-- Private implementation shared by the profile and the eligible matching candidates.
create function lamthem.published_review_ratings(p_subjects uuid[],p_role text,p_now timestamptz)
returns table(subject_id uuid,subject_role text,average numeric,review_count bigint)
language sql stable set search_path = '' as $$
  select r.subject_id,r.subject_role,avg(r.stars),count(*)
  from lamthem.reviews r
  where r.subject_id=any(p_subjects) and (p_role is null or r.subject_role=p_role)
    and r.publish_at<=p_now and not exists(
      select from lamthem.invitations i join lamthem.payment_recipe_jobs t on t.job_id=i.job_id
      where i.id=r.invitation_id
    )
  group by r.subject_id,r.subject_role;
$$;

create function lamthem.read_own_review_ratings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(auth.uid());
  actor_ratings jsonb;
begin
  select coalesce(jsonb_object_agg(role,jsonb_build_object('average',r.average,'count',coalesce(r.review_count,0))), '{}')
  into strict actor_ratings
  from (values ('worker'),('requester')) roles(role)
  left join lamthem.published_review_ratings(array[actor],null,statement_timestamp()) r on r.subject_role=role;
  return actor_ratings;
end;
$$;

create or replace function lamthem.read_own_profile()
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'user_id', p.user_id,
    'display_name', p.display_name,
    'avatar_url', p.avatar_url,
    'phone', c.phone,
    'city', p.city,
    'area', p.area,
    'radius_m', p.radius_m,
    'language', p.language,
    'profile_complete', p.profile_complete,
    'version', p.version,
    'created_at', p.created_at,
    'updated_at', p.updated_at,
    'ratings', lamthem.read_own_review_ratings()
  )
  from lamthem.profiles as p
  left join lamthem.private_contacts as c on c.user_id = p.user_id
  where p.user_id = (select auth.uid());
$$;

create function lamthem.review_detail(a lamthem.review_assignments,p_actor uuid,p_now timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'owner',p_actor,'invitation',a.invitation_id,'activity',a.activity,
    'counterparty',case when p_actor=a.requester_id then a.worker_name else a.requester_name end,
    'target_role',case when p_actor=a.requester_id then 'worker' else 'requester' end,
    'deadline',a.deadline,'server_now',p_now,
    'own_stars',mine.stars,'received_stars',incoming.stars,
    'published_at',least(case when mine.publish_at<=p_now then mine.publish_at end,incoming.publish_at),
    'state',case
      when mine.publish_at<=p_now or incoming.stars is not null then 'published'
      when p_now>=a.deadline or p_now<a.closed_at then 'closed'
      when mine.stars is not null then 'submitted'
      else 'open' end
  )
  from (values (a.invitation_id)) ids(id)
  left join lamthem.reviews mine on mine.invitation_id=ids.id and mine.author_id=p_actor
  left join lamthem.reviews incoming on incoming.invitation_id=ids.id
    and incoming.subject_id=p_actor and incoming.publish_at<=p_now;
$$;

create function lamthem.read_review(p_owner uuid,p_invitation uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  assignment lamthem.review_assignments%rowtype;
begin
  select * into assignment from lamthem.review_assignments a
    where a.invitation_id=p_invitation and actor in (a.requester_id,a.worker_id);
  if not found then raise exception 'LAMTHEM_REVIEW_UNAVAILABLE' using errcode='42501'; end if;
  return lamthem.review_detail(assignment,actor,statement_timestamp());
end;
$$;

create function lamthem.submit_review(p_owner uuid,p_invitation uuid,p_stars numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  assignment lamthem.review_assignments%rowtype;
  sent_stars smallint;
  sent_at timestamptz;
  visible_at timestamptz;
begin
  if p_stars is null or not (p_stars between 1 and 5) or p_stars<>trunc(p_stars) then
    raise exception 'LAMTHEM_REVIEW_STARS_INVALID' using errcode='22023';
  end if;
  -- Serialize the two submissions with each other and with financial closure.
  perform 1 from lamthem.recruitment_assignments ra
  join lamthem.invitations i on i.id=ra.invitation_id
  join lamthem.jobs j on j.id=i.job_id
  where ra.invitation_id=p_invitation and actor in (j.requester_id,i.worker_id)
    and j.requester_id<>i.worker_id and i.state='accepted'
  for no key update of ra;
  if not found then raise exception 'LAMTHEM_REVIEW_UNAVAILABLE' using errcode='42501'; end if;

  select * into assignment from lamthem.review_assignments a where a.invitation_id=p_invitation;
  if not found then raise exception 'LAMTHEM_REVIEW_UNAVAILABLE' using errcode='42501'; end if;
  sent_at := clock_timestamp();
  select r.stars into sent_stars from lamthem.reviews r where r.invitation_id=p_invitation and r.author_id=actor;
  if found then
    if sent_stars<>p_stars then raise exception 'LAMTHEM_REVIEW_IMMUTABLE' using errcode='55000'; end if;
    return lamthem.review_detail(assignment,actor,sent_at);
  end if;
  if sent_at>=assignment.deadline or sent_at<assignment.closed_at then
    raise exception 'LAMTHEM_REVIEW_EXPIRED' using errcode='55000';
  end if;

  -- Before its deadline the first row is private. A second row advances both publication times in the same transaction.
  update lamthem.reviews r set publish_at=sent_at where r.invitation_id=p_invitation;
  visible_at := case when found then sent_at else assignment.deadline end;
  insert into lamthem.reviews(invitation_id,author_id,subject_id,subject_role,stars,submitted_at,publish_at)
    values (p_invitation,actor,
      case when actor=assignment.requester_id then assignment.worker_id else assignment.requester_id end,
      case when actor=assignment.requester_id then 'worker' else 'requester' end,
      p_stars::smallint,sent_at,visible_at);
  return lamthem.review_detail(assignment,actor,sent_at);
end;
$$;

create function public.lamthem_review(p_owner uuid,p_invitation uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.read_review(p_owner,p_invitation);
$$;

create function public.lamthem_submit_review(p_owner uuid,p_invitation uuid,p_stars numeric)
returns jsonb language sql security invoker set search_path = '' as $$
  select lamthem.submit_review(p_owner,p_invitation,p_stars);
$$;

-- Virtual notices are visible at the server timestamp, so expiry needs no scheduled writes.
create function lamthem.review_notification_center(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  prior jsonb := lamthem.notification_center(actor);
  now_at timestamptz := statement_timestamp();
begin
  return jsonb_build_object('owner',actor,'notifications',coalesce((
    select jsonb_agg(item order by happened_at desc,tie)
    from (
      select item,(item->>'at')::timestamptz as happened_at,'prior:'||position as tie
      from jsonb_array_elements(prior->'notifications') with ordinality n(item,position)
      union all
      select jsonb_build_object('kind',event.kind,'review',a.invitation_id,'activity',a.activity,'at',event.happened_at),
        event.happened_at,event.kind||':'||a.invitation_id
      from lamthem.review_assignments a
      left join lateral (
        select min(r.publish_at) filter (where r.publish_at<=now_at) as visible_at,
          bool_or(r.author_id=actor) as own_submitted
        from lamthem.reviews r where r.invitation_id=a.invitation_id
      ) published on true
      cross join lateral (values
        ('review_open',case when published.visible_at is null and not coalesce(published.own_submitted,false) and now_at>=a.closed_at and now_at<a.deadline then a.closed_at end),
        ('review_published',published.visible_at)
      ) event(kind,happened_at)
      where actor in (a.worker_id,a.requester_id) and event.happened_at is not null
      order by happened_at desc,tie limit 50
    ) events
  ),'[]'::jsonb));
end;
$$;

create or replace function public.lamthem_notification_center(p_owner uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.review_notification_center(p_owner);
$$;

revoke all on function lamthem.published_review_ratings(uuid[],text,timestamptz),lamthem.read_own_review_ratings(),
  lamthem.review_detail(lamthem.review_assignments,uuid,timestamptz),lamthem.read_review(uuid,uuid),
  lamthem.submit_review(uuid,uuid,numeric),lamthem.review_notification_center(uuid),
  public.lamthem_review(uuid,uuid),public.lamthem_submit_review(uuid,uuid,numeric)
  from public,anon,authenticated,service_role;

grant execute on function lamthem.read_own_review_ratings(),lamthem.read_review(uuid,uuid),
  lamthem.submit_review(uuid,uuid,numeric),lamthem.review_notification_center(uuid),
  public.lamthem_review(uuid,uuid),public.lamthem_submit_review(uuid,uuid,numeric)
  to authenticated;

-- Keep the validated availability, distance, eligibility and neutral tie-break unchanged.
-- Read published ratings once for the already eligible candidate set.
do $matching$
declare
  definition text := replace(pg_get_functiondef('lamthem.match_snapshot(uuid,uuid,text,text,boolean,timestamptz)'::regprocedure), E'\r\n', E'\n');
  old_status text := $old$      m.worker_average, coalesce(m.worker_review_count,0) as worker_review_count,
$old$;
  source_end text := $old$    select * from checked_requirements where requirements_satisfied is true
  )
  select jsonb_build_object('status','ok'$old$;
  rated_end text := $new$    select * from checked_requirements where requirements_satisfied is true
  ), candidate_ratings as materialized (
    select * from lamthem.published_review_ratings(
      (select array_agg(worker_id) from accepted_requirements),'worker',p_now)
  )
  select jsonb_build_object('status','ok'$new$;
  old_rating text := $old$'rating',w.worker_average,'review_count',w.worker_review_count$old$;
  new_rating text := $new$'rating',r.average,'review_count',coalesce(r.review_count,0)$new$;
  old_order text := $old$order by w.worker_average desc nulls last, w.worker_id) from accepted_requirements w)$old$;
  new_order text := $new$order by r.average desc nulls last, w.worker_id) from accepted_requirements w
        left join candidate_ratings r on r.subject_id=w.worker_id)$new$;
  fragment text;
begin
  foreach fragment in array array[old_status,source_end,old_rating,old_order] loop
    if length(definition)-length(replace(definition,fragment,''))<>length(fragment) then
      raise exception 'LAMTHEM_REVIEW_MATCHING_BASELINE_CHANGED';
    end if;
  end loop;
  execute replace(replace(replace(replace(definition,old_status,''),source_end,rated_end),old_rating,new_rating),old_order,new_order);
end;
$matching$;

commit;
