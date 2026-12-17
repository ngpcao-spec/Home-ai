begin;

set local lock_timeout = '500ms';

create table lamthem.admin_memberships (
  user_id uuid not null references auth.users(id),
  role text not null check (role in ('observer','support','reviewer','evidence','catalog','operator','supervisor')),
  granted_at timestamptz not null default clock_timestamp(),
  primary key(user_id,role)
);

create table lamthem.admin_journal (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  action text not null,
  resource_id uuid,
  reason text not null check (char_length(reason) between 3 and 500),
  old_state jsonb not null default '{}',
  new_state jsonb not null default '{}',
  request_id uuid,
  fingerprint bytea,
  happened_at timestamptz not null default clock_timestamp(),
  unique(actor_id,request_id)
);

create table lamthem.admin_incidents (
  invitation_id uuid not null references lamthem.recruitment_assignments(invitation_id),
  kind text not null check (kind in ('work','interruption','payment')),
  reported_at timestamptz not null,
  status text not null default 'new' check (status in ('new','reviewing','waiting','resolved','closed')),
  administrator uuid references auth.users(id),
  original jsonb not null,
  decision text check (decision in ('work_established','interruption_established','documented')),
  resolved_at timestamptz,
  evidence_hold boolean not null default true,
  primary key(invitation_id,kind)
);

create table lamthem.admin_incident_entries (
  id bigint generated always as identity primary key,
  invitation_id uuid not null,
  kind text not null,
  author_id uuid not null,
  source text not null check (source in ('internal','requester','worker','financial_proposal')),
  body text not null check (char_length(body) between 3 and 2000),
  proposed_vnd bigint check (proposed_vnd between 0 and 9007199254740991),
  created_at timestamptz not null default clock_timestamp(),
  foreign key(invitation_id,kind) references lamthem.admin_incidents(invitation_id,kind)
);
create index admin_entries_case_idx on lamthem.admin_incident_entries(invitation_id,kind,id desc);

create table lamthem.admin_evidence_grants (
  administrator uuid not null references auth.users(id),
  invitation_id uuid not null,
  kind text not null,
  reason text not null check (char_length(reason) between 3 and 500),
  expires_at timestamptz not null,
  primary key(administrator,invitation_id,kind),
  foreign key(invitation_id,kind) references lamthem.admin_incidents(invitation_id,kind)
);

create table lamthem.admin_review_flags (
  invitation_id uuid not null,
  author_id uuid not null,
  status text not null check (status in ('flagged','reviewed')),
  primary key(invitation_id,author_id),
  foreign key(invitation_id,author_id) references lamthem.reviews(invitation_id,author_id)
);

create table lamthem.admin_settings (
  singleton boolean primary key default true check (singleton),
  default_radius_m integer not null default 5000 check (default_radius_m in (1000,3000,5000,10000,15000,20000))
);
insert into lamthem.admin_settings default values;

create table lamthem.admin_match_latest (
  job_id uuid primary key references lamthem.jobs(id),
  happened_at timestamptz not null,
  eligible integer not null check (eligible>=0)
);

create table lamthem.admin_operation_daily (
  local_day date not null,
  operation text not null,
  model text not null default '',
  calls bigint not null default 0,
  errors bigint not null default 0,
  duration_ms bigint not null default 0,
  input_tokens bigint,
  output_tokens bigint,
  audio_seconds numeric,
  cost_usd numeric,
  costs_observed bigint not null default 0,
  primary key(local_day,operation,model)
);

do $$
declare t text;
begin
  foreach t in array array['admin_memberships','admin_journal','admin_incidents','admin_incident_entries','admin_evidence_grants',
    'admin_review_flags','admin_settings','admin_match_latest','admin_operation_daily']
  loop
    execute format('alter table lamthem.%I enable row level security',t);
    execute format('alter table lamthem.%I force row level security',t);
    execute format('revoke all on lamthem.%I from public,anon,authenticated,service_role',t);
  end loop;
end;
$$;

alter table lamthem.categories add column description_vi text not null default '' check (char_length(description_vi)<=500),
  add column examples text[] not null default '{}' check (cardinality(examples)<=10),
  add column synonyms text[] not null default '{}' check (cardinality(synonyms)<=12);
alter table lamthem.activities add column description_vi text not null default '' check (char_length(description_vi)<=500),
  add column examples text[] not null default '{}' check (cardinality(examples)<=10),
  add column synonyms text[] not null default '{}' check (cardinality(synonyms)<=12);

create index lamthem_admin_jobs_cohort_idx on lamthem.jobs(created_at desc,id desc) where state='confirmed';
create index lamthem_admin_profiles_page_idx on lamthem.profiles(created_at desc,user_id desc);
create index lamthem_admin_published_reviews_idx on lamthem.reviews(publish_at desc,invitation_id,author_id) where not is_recipe;
create index lamthem_admin_assignment_confirmed_idx on lamthem.recruitment_assignments(confirmed_at);
create index lamthem_admin_invitation_period_idx on lamthem.invitations(sent_at);
create index lamthem_admin_payments_declared_idx on lamthem.payments(declared_at);

create function lamthem.admin_permissions(p_user uuid)
returns text[] language sql stable set search_path = '' as $$
  select coalesce(array_agg(distinct permission order by permission),'{}')
  from lamthem.admin_memberships m
  cross join lateral unnest(case m.role
    when 'observer' then array['overview']
    when 'support' then array['overview','users','jobs','incidents','casework']
    when 'reviewer' then array['overview','jobs','incidents','casework','resolve','reviews','flag_review']
    when 'evidence' then array['incidents','evidence']
    when 'catalog' then array['catalog','edit_catalog']
    when 'operator' then array['overview','costs','settings','edit_settings']
    when 'supervisor' then array['overview','users','jobs','incidents','casework','resolve','reviews','flag_review',
      'catalog','edit_catalog','costs','settings','edit_settings','suspend','journal']
  end) permission
  where m.user_id=p_user;
$$;

create function lamthem.admin_actor(p_permission text default null)
returns uuid language plpgsql stable set search_path = '' as $$
declare
  actor uuid := auth.uid();
  permissions text[];
  claim_session uuid;
begin
  if actor is null or coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
     or coalesce(auth.jwt()->>'session_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    raise exception 'LAMTHEM_ADMIN_DENIED' using errcode='42501';
  end if;
  claim_session := (auth.jwt()->>'session_id')::uuid;
  if not exists(select from auth.sessions s where s.id=claim_session and s.user_id=actor and (s.not_after is null or s.not_after>statement_timestamp())) then
    raise exception 'LAMTHEM_ADMIN_DENIED' using errcode='42501';
  end if;
  permissions := lamthem.admin_permissions(actor);
  if cardinality(permissions)=0 or (p_permission is not null and not p_permission=any(permissions)) then
    raise exception 'LAMTHEM_ADMIN_DENIED' using errcode='42501';
  end if;
  return actor;
end;
$$;

-- Reserved for a database operator. Requests from the application never change their own roles.
create function lamthem.admin_set_membership(p_operator uuid,p_member uuid,p_role text,p_grant boolean,p_reason text)
returns void language plpgsql set search_path = '' as $$
declare old_role boolean;
begin
  if p_grant is null or p_role is null or p_role not in ('observer','support','reviewer','evidence','catalog','operator','supervisor')
    or not exists(select from auth.users where id=p_operator)
    or not exists(select from auth.users where id=p_member) or coalesce(char_length(trim(p_reason)),0) not between 3 and 500 then
    raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('lamthem-membership:'||p_member,0));
  select exists(select from lamthem.admin_memberships where user_id=p_member and role=p_role) into old_role;
  if old_role is not distinct from p_grant then return; end if;
  if p_grant then
    insert into lamthem.admin_memberships(user_id,role) values(p_member,p_role);
  else
    delete from lamthem.admin_memberships where user_id=p_member and role=p_role;
    delete from lamthem.admin_evidence_grants where administrator=p_member and not 'evidence'=any(lamthem.admin_permissions(p_member));
  end if;
  insert into lamthem.admin_journal(actor_id,action,resource_id,reason,old_state,new_state)
    values(p_operator,'membership',p_member,trim(p_reason),jsonb_build_object('role',p_role,'granted',old_role),
      jsonb_build_object('role',p_role,'granted',p_grant));
end;
$$;

create view lamthem.admin_recipe_jobs with (security_invoker=true) as
  select job_id from lamthem.payment_recipe_jobs union select job_id from lamthem.review_recipe_jobs;

create function lamthem.admin_is_recipe(p_job uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists(select from lamthem.admin_recipe_jobs where job_id=p_job);
$$;

-- The write path still takes the original job and worker locks. Suspension affects new
-- recruiting and availability, never reservations or ongoing mission actions.
create function lamthem.admin_recruitment_blocked(p_actor uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists(select from lamthem.match_worker_status s where s.worker_id=p_actor and s.suspended);
$$;

create function lamthem.admin_require_active()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  worker_id uuid;
  subject uuid;
begin
  if tg_table_name='jobs' then
    if new.state<>'confirmed' then return new; end if;
    if tg_op='UPDATE' and old.state='confirmed' then return new; end if;
    owner_id := new.requester_id;
  elsif tg_table_name='live_availability' then
    worker_id := new.user_id;
  elsif tg_table_name='invitation_waves' then
    select requester_id into owner_id from lamthem.jobs where id=new.job_id;
  else
    select j.requester_id,i.worker_id into owner_id,worker_id
    from lamthem.invitations i join lamthem.jobs j on j.id=i.job_id where i.id=new.invitation_id;
  end if;
  -- Recruitment takes shared locks; an administrator takes the exclusive lock only
  -- for the affected person. The locks do not compete with existing profile row locks.
  for subject in select distinct id from unnest(array[owner_id,worker_id]) id where id is not null order by id loop
    perform pg_advisory_xact_lock_shared(hashtextextended('lamthem-suspension:'||subject,0));
  end loop;
  if lamthem.admin_recruitment_blocked(owner_id) or lamthem.admin_recruitment_blocked(worker_id) then
    raise exception 'LAMTHEM_ACCOUNT_SUSPENDED' using errcode='42501';
  end if;
  return new;
end;
$$;

create trigger lamthem_admin_active_job before insert or update of state on lamthem.jobs
  for each row execute function lamthem.admin_require_active();
create trigger lamthem_admin_active_wave before insert on lamthem.invitation_waves
  for each row execute function lamthem.admin_require_active();
create trigger lamthem_admin_active_assignment before insert on lamthem.recruitment_assignments
  for each row execute function lamthem.admin_require_active();
create trigger lamthem_admin_active_presence before insert or update on lamthem.live_availability
  for each row execute function lamthem.admin_require_active();

do $replacement$
declare
  body text := pg_get_functiondef('lamthem.replace_cancelled_worker(lamthem.invitations,uuid,timestamptz)'::regprocedure);
  marker text := '  if lamthem.mission_wave_mode(p_offer) is distinct from';
begin
  if strpos(body,marker)=0 then raise exception 'LAMTHEM_ADMIN_REPLACEMENT_BASELINE'; end if;
  execute replace(body,marker,'  if lamthem.admin_recruitment_blocked(p_requester) then return ''stopped''; end if;'||chr(10)||marker);
end;
$replacement$;

create function lamthem.default_search_radius()
returns integer language sql stable security definer set search_path = '' as $$
  select default_radius_m from lamthem.admin_settings where singleton;
$$;
alter table lamthem.profiles alter column radius_m set default lamthem.default_search_radius();

-- Supply the catalogue metadata through the existing authorized API.
do $catalog$
declare
  body text := pg_get_functiondef('lamthem.recruitment_catalogue(uuid)'::regprocedure);
  marker text := '''label'', a.name_vi, ''category'', c.name_vi';
  owner_key text := '''owner'', owner_id, ''catalogue''';
begin
  if strpos(body,marker)=0 or strpos(body,owner_key)=0 then raise exception 'LAMTHEM_ADMIN_CATALOG_BASELINE'; end if;
  execute replace(replace(body,marker,marker||', ''synonyms'', a.synonyms || c.synonyms'),owner_key,
    '''owner'', owner_id, ''default_radius_m'', lamthem.default_search_radius(), ''catalogue''');
end;
$catalog$;

revoke all on lamthem.admin_recipe_jobs from public,anon,authenticated,service_role;
revoke all on sequence lamthem.admin_journal_id_seq,lamthem.admin_incident_entries_id_seq from public,anon,authenticated,service_role;
revoke all on function lamthem.admin_permissions(uuid),lamthem.admin_actor(text),lamthem.admin_set_membership(uuid,uuid,text,boolean,text),
  lamthem.admin_is_recipe(uuid),lamthem.admin_recruitment_blocked(uuid),lamthem.admin_require_active(),lamthem.default_search_radius()
  from public,anon,authenticated,service_role;

create view lamthem.admin_incident_register with (security_invoker=true) as
  with sources as (
    select a.invitation_id,'work'::text as kind,a.work_disputed_at as reported_at,
      jsonb_build_object('reason',a.work_dispute_reason,'work_reported_at',a.work_reported_at) as details
    from lamthem.recruitment_assignments a where a.work_disputed_at is not null
    union all
    select a.invitation_id,'interruption',coalesce(a.interruption_resolved_at,a.interruption_at),
      jsonb_build_object('reason',a.interruption_dispute_reason,'initial_reason',a.interruption_reason,
        'reported_by',a.interruption_by,'interruption_at',a.interruption_at)
    from lamthem.recruitment_assignments a where a.interruption_decision='disputed'
    union all
    select p.invitation_id,'payment',min(p.reported_at),'{}'
    from lamthem.payment_reports p group by p.invitation_id
  )
  select coalesce(s.invitation_id,c.invitation_id) as invitation_id,coalesce(s.kind,c.kind) as kind,
    coalesce(c.reported_at,s.reported_at) as reported_at,coalesce(c.status,'new') as status,
    c.administrator,coalesce(c.original,s.details) as original,c.decision,c.resolved_at,coalesce(c.evidence_hold,true) as evidence_hold
  from sources s full join lamthem.admin_incidents c using(invitation_id,kind);
revoke all on lamthem.admin_incident_register from public,anon,authenticated,service_role;

create view lamthem.admin_visible_reviews with (security_invoker=true) as
  select r.invitation_id,r.author_id,r.subject_id,r.subject_role,r.stars,r.submitted_at,r.publish_at,i.job_id,
    (r.is_recipe or lamthem.admin_is_recipe(i.job_id)) as recipe
  from lamthem.reviews r join lamthem.invitations i on i.id=r.invitation_id
  where r.publish_at<=statement_timestamp();
revoke all on lamthem.admin_visible_reviews from public,anon,authenticated,service_role;

create function lamthem.admin_dashboard(p_from date,p_to date,p_recipe boolean)
returns jsonb language sql stable set search_path = '' as $$
  with bounds as (
    select p_from::timestamp at time zone 'Asia/Ho_Chi_Minh' as lo,
      (p_to+1)::timestamp at time zone 'Asia/Ho_Chi_Minh' as hi,statement_timestamp() as now_at
  ), cohort as materialized (
    select j.id,j.version,j.requester_id,j.headcount,j.activity_id,j.created_at,j.pay_vnd,j.pay_type,coalesce(l.area,'') as area
    from lamthem.jobs j left join lamthem.job_locations l on l.job_id=j.id cross join bounds b
    where j.state='confirmed' and j.created_at>=b.lo and j.created_at<b.hi
      and lamthem.admin_is_recipe(j.id)=p_recipe
  ), cohort_offers as materialized (
    select i.id,i.job_id,i.worker_id,i.state,i.decided_at,a.confirmed_at,a.cancelled_at,
      a.work_started_at,a.work_confirmed_at,a.work_disputed_at,a.work_reported_at,a.interruption_at,a.interruption_decision
    from cohort j join lamthem.invitations i on i.job_id=j.id
    left join lamthem.recruitment_assignments a on a.invitation_id=i.id
  ), staffing as (
    select j.id,j.headcount,j.created_at,count(o.confirmed_at) filter (where o.cancelled_at is null) as filled,
      max(o.confirmed_at) filter (where o.cancelled_at is null) as filled_at,
      count(o.id) as sent,count(*) filter (where o.state='accepted') as accepted,
      count(*) filter (where o.state='refused') as refused
    from cohort j left join cohort_offers o on o.job_id=j.id group by j.id,j.headcount,j.created_at
  ), status as (
    select case
      when o.cancelled_at is not null then 'cancelled'
      when o.work_disputed_at is not null or o.interruption_decision='disputed' then 'disputed'
      when o.interruption_decision='agreed' then 'interrupted'
      when o.interruption_at is not null then 'interruption_pending'
      when o.work_confirmed_at is not null then 'completed'
      when o.work_reported_at is not null then 'waiting'
      when o.work_started_at is not null then 'working'
      when exists(select from lamthem.job_slots s where s.job_id=o.job_id and s.ends_at>b.now_at) then 'upcoming'
      else 'waiting' end as state,count(*) as n
    from cohort_offers o cross join bounds b where o.confirmed_at is not null group by 1

  ), open_cases as (
    select distinct i.job_id from lamthem.admin_incident_register c join lamthem.invitations i on i.id=c.invitation_id
    join cohort j on j.id=i.job_id where c.status not in ('resolved','closed')
  ), job_states as (
    select case when disputed then 'disputed' when working then 'working' when upcoming then 'upcoming'
      when waiting then 'waiting' when completed then 'completed' when interrupted then 'interrupted' else 'cancelled' end as state,
      count(*) as n
    from (
      select o.job_id,
        count(o.confirmed_at) filter(where o.cancelled_at is null and o.work_started_at is not null
          and o.work_confirmed_at is null and o.work_reported_at is null and o.interruption_at is null)>0 as working,
        count(o.confirmed_at) filter(where o.cancelled_at is null and o.work_confirmed_at is null
          and o.interruption_at is null and next_slot.soon)>0 as upcoming,
        count(o.confirmed_at) filter(where o.cancelled_at is null and o.work_confirmed_at is null
          and o.interruption_decision is distinct from 'agreed')>0 as waiting,
        count(o.work_confirmed_at)>0 as completed,count(*) filter(where o.interruption_decision='agreed')>0 as interrupted,
        open_cases.job_id is not null as disputed
      from cohort_offers o left join open_cases on open_cases.job_id=o.job_id cross join bounds b
      cross join lateral (select exists(select from lamthem.job_slots s where s.job_id=o.job_id and s.ends_at>b.now_at) as soon) next_slot
      group by o.job_id,open_cases.job_id having count(o.confirmed_at)>0
    ) metrics group by 1
  ), role_ratings as (
    select subject_role,count(*) as n,avg(stars) as average
    from lamthem.admin_visible_reviews r cross join bounds b
    where r.recipe=p_recipe and r.publish_at>=b.lo and r.publish_at<b.hi group by subject_role
  ), payments as (
    select coalesce(sum(a.planned_vnd),0) as agreed,
      coalesce(sum(p.amount_vnd) filter (where p.declared_at is not null),0) as declared,
      coalesce(sum(p.amount_vnd) filter (where p.received_at is not null),0) as received,
      count(*) filter(where a.payable and p.received_at is null and p.issue_at is null) as waiting,
      count(*) filter(where p.issue_at is not null) as disputed
    from lamthem.payment_assignments a join cohort j on j.id=a.job_id
    left join lamthem.payments p on p.invitation_id=a.invitation_id
    where a.cancelled_at is null
  ), categories as (
    select coalesce(c.name_vi,'Chưa phân loại') as name,count(*) as n
    from cohort j left join lamthem.activities a on a.id=j.activity_id left join lamthem.categories c on c.id=a.category_id
    group by 1 order by n desc,name limit 13
  ), wards as (
    select j.area,count(*) as n,
      count(*) filter (where s.filled>=s.headcount) as full,
      percentile_disc(.5) within group (order by j.pay_vnd) filter(where j.pay_type='hourly') as hourly_median
    from cohort j join staffing s on s.id=j.id where j.area<>'' group by j.area having count(*)>=3
    order by n desc,j.area limit 12
  ), area_cells as (
    select ((l.latitude>=12.25)::int*2+(l.longitude>=109.19)::int) as cell,count(*) as n
    from cohort j join lamthem.match_job_locations l on l.job_id=j.id and l.job_revision=j.version
    where l.latitude between 12.10 and 12.39 and l.longitude between 108.95 and 109.35
    group by 1 having count(*)>=3
  ), daily as (
    select d::date as day from generate_series(p_from::timestamp,p_to::timestamp,interval '1 day') d
  ), new_profiles as (
    select (p.created_at at time zone 'Asia/Ho_Chi_Minh')::date as day,count(*) as n
    from lamthem.profiles p cross join bounds b where p.created_at>=b.lo and p.created_at<b.hi group by 1
  ), new_demands as (
    select (s.created_at at time zone 'Asia/Ho_Chi_Minh')::date as day,count(*) as n,
      sum(s.headcount) as seats,sum(least(s.headcount,s.filled)) as filled
    from staffing s group by 1
  ), achieved as (
    select (a.work_confirmed_at at time zone 'Asia/Ho_Chi_Minh')::date as day,count(*) n
    from lamthem.recruitment_assignments a join lamthem.invitations i on i.id=a.invitation_id cross join bounds b
    where a.work_confirmed_at>=b.lo and a.work_confirmed_at<b.hi and lamthem.admin_is_recipe(i.job_id)=p_recipe group by 1
  )
  select jsonb_build_object(
    'users',jsonb_build_object(
      'accounts',(select count(*) from lamthem.profiles),
      'new_accounts',(select coalesce(sum(n),0) from new_profiles),
      'active_workers',(select count(distinct w.worker_id) from lamthem.worker_activities w
        join lamthem.activities a on a.id=w.activity_id and a.active join lamthem.categories c on c.id=a.category_id and c.active where w.active),
      'available_now',(select count(*) from lamthem.live_availability l cross join bounds b where l.ends_at>b.now_at
        and not lamthem.admin_recruitment_blocked(l.user_id)),
      'requesters',(select count(distinct requester_id) from cohort)),
    'recruitment',(select jsonb_build_object('requests',count(*),'seats',coalesce(sum(headcount),0),
      'filled',coalesce(sum(least(headcount,filled)),0),'complete',count(*) filter(where filled>=headcount),
      'completion_rate',round(100.0*count(*) filter(where filled>=headcount)/nullif(count(*),0),1),
      'coverage_rate',round(100.0*sum(least(headcount,filled))/nullif(sum(headcount),0),1),
      'no_candidates',(select count(*) filter(where ml.eligible=0) from lamthem.admin_match_latest ml join cohort j on j.id=ml.job_id),
      'observed_matching',(select count(*) from lamthem.admin_match_latest ml join cohort j on j.id=ml.job_id),
      'invited',coalesce(sum(sent),0),'accepted',coalesce(sum(accepted),0),'refused',coalesce(sum(refused),0),
      'acceptance_rate',round(100.0*sum(accepted)/nullif(sum(sent),0),1),
      'refusal_rate',round(100.0*sum(refused)/nullif(sum(sent),0),1),
      'average_minutes',round(avg(extract(epoch from (filled_at-created_at))/60) filter(where filled>=headcount and filled_at>=created_at),1))
      from staffing),
    'missions',(select coalesce(jsonb_object_agg(state,n),'{}') from job_states),
    'participations',(select coalesce(jsonb_object_agg(state,n),'{}') from status),
    'payments',(select to_jsonb(payments) from payments),
    'quality',jsonb_build_object('ratings',(select coalesce(sum(n),0) from role_ratings),
      'roles',(select coalesce(jsonb_object_agg(subject_role,jsonb_build_object('n',n,'average',average)),'{}') from role_ratings),
      'incidents',(select count(*) from lamthem.admin_incident_register ir join lamthem.invitations i on i.id=ir.invitation_id
        join cohort j on j.id=i.job_id where ir.status not in ('resolved','closed'))),
    'categories',(select coalesce(jsonb_agg(to_jsonb(categories) order by n desc,name),'[]') from categories),
    'areas',(select coalesce(jsonb_agg(to_jsonb(wards) order by n desc,area),'[]') from wards),
    'map',(select coalesce(jsonb_agg(to_jsonb(area_cells) order by cell),'[]') from area_cells),
    'daily',(select jsonb_agg(jsonb_build_object('day',d.day,'registrations',coalesce(p.n,0),'requests',coalesce(j.n,0),
      'completed',coalesce(a.n,0),'coverage',round(100.0*j.filled/nullif(j.seats,0),1)) order by d.day)
      from daily d left join new_profiles p on p.day=d.day left join new_demands j on j.day=d.day left join achieved a on a.day=d.day));
$$;

-- pg_cron may be absent in a disposable database. Only the two existing Làm Thêm jobs enter the projection.
create function lamthem.admin_cron()
returns jsonb language plpgsql stable set search_path = '' as $$
declare result jsonb;
begin
  if to_regclass('cron.job') is null or to_regclass('cron.job_run_details') is null then return null; end if;
  execute $query$
    select coalesce(jsonb_agg(jsonb_build_object('name',j.jobname,'active',j.active,'schedule',j.schedule,
      'last_started',r.start_time,'last_ended',r.end_time,'last_status',r.status,'run_id',r.runid) order by j.jobname),'[]')
    from cron.job j left join lateral (
      select runid,start_time,end_time,status from cron.job_run_details where jobid=j.jobid order by runid desc limit 1
    ) r on true
    where j.jobname in ('lamthem_live_availability_cleanup','lamthem_mission_reminders')
  $query$ into result;
  return result;
end;
$$;

create function lamthem.admin_costs(p_from date,p_to date,p_include_database_size boolean default true)
returns jsonb language sql stable set search_path = '' as $$
  with usage_log as materialized (
    select * from lamthem.admin_operation_daily where local_day between p_from and p_to
  ), metrics as (
    select operation,model,sum(calls) as calls,sum(errors) as errors,
      round(sum(duration_ms)::numeric/nullif(sum(calls),0),2) as average_ms,
      sum(input_tokens) as input_tokens,sum(output_tokens) as output_tokens,sum(audio_seconds) as audio_seconds,
      sum(cost_usd) as cost_usd,sum(costs_observed) as costs_observed
    from usage_log group by operation,model
  ), ia_days as (
    select local_day,sum(calls) as calls,sum(cost_usd) as cost_usd,sum(costs_observed) as costs_observed
    from usage_log where operation in ('parse','parse_text','parse_voice','transcribe') group by local_day
  ), bucket_use as (
    select b.id,count(o.name) as objects,coalesce(sum(case when o.metadata->>'size' ~ '^[0-9]{1,14}$'
      then (o.metadata->>'size')::bigint end),0) as bytes,
      count(o.name) filter(where not coalesce(o.metadata->>'size' ~ '^[0-9]{1,14}$',false)) as missing_sizes
    from storage.buckets b left join storage.objects o on o.bucket_id=b.id
    where b.id in ('lamthem-chat-photos','lamthem-bank-qr') group by b.id
  ), app_relations as (
    select coalesce(sum(pg_total_relation_size(c.oid)),0) as bytes
    from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='lamthem' and c.relkind='r'
  )
  select jsonb_build_object(
    'period_start',p_from,'period_end',p_to,
    'operations',(select coalesce(jsonb_agg(to_jsonb(m) order by operation,model),'[]') from metrics m),
    'daily_ai',(select coalesce(jsonb_agg(to_jsonb(d) order by local_day),'[]') from ia_days d),
    'quota_attempts',(select sum(attempts) from lamthem.request_assist_usage where local_day between p_from and p_to),
    'storage',(select coalesce(jsonb_agg(to_jsonb(b) order by id),'[]') from bucket_use b),
    'database_bytes',case when p_include_database_size then (select bytes from app_relations) end,
    'cron',lamthem.admin_cron(),
    'voice',(select jsonb_build_object('pilot_enabled',s.enabled,'restricted',s.pilot_only,
      'recorded_calls',count(v.id),'observed_seconds',sum(v.duration_seconds),'durations_available',count(v.duration_seconds))
      from lamthem.voice_settings s left join lamthem.voice_calls v
        on (v.created_at at time zone 'Asia/Ho_Chi_Minh')::date between p_from and p_to
      where s.singleton group by s.enabled,s.pilot_only),
    'route_api_cost_usd',0,'shared_supabase_billing',null,'stringee_billed_minutes',null,'stringee_cost_usd',null);
$$;

create function lamthem.admin_record_daily(p_operation text,p_model text,p_error boolean,p_duration integer,
    p_input bigint default null,p_output bigint default null,p_audio numeric default null)
returns void language sql set search_path = '' as $$
  insert into lamthem.admin_operation_daily as d(local_day,operation,model,calls,errors,duration_ms,input_tokens,output_tokens,audio_seconds)
  values((clock_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date,p_operation,p_model,1,p_error::int,p_duration,p_input,p_output,p_audio)
  on conflict(local_day,operation,model) do update set calls=d.calls+1,errors=d.errors+excluded.errors,
    duration_ms=d.duration_ms+excluded.duration_ms,input_tokens=nullif(coalesce(d.input_tokens,0)+coalesce(excluded.input_tokens,0),0),
    output_tokens=nullif(coalesce(d.output_tokens,0)+coalesce(excluded.output_tokens,0),0),
    audio_seconds=nullif(coalesce(d.audio_seconds,0)+coalesce(excluded.audio_seconds,0),0);
$$;

create function public.lamthem_record_assist_metrics(p_operation text,p_model text,p_ok boolean,p_duration integer,
    p_input bigint default null,p_output bigint default null,p_audio numeric default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_operation is null or p_operation not in ('parse','parse_text','parse_voice','transcribe') or p_model is null
    or p_model !~ '^[A-Za-z0-9_.-]{1,100}$' or p_ok is null or p_duration is null or p_duration not between 0 and 120000
    or (p_input is not null and p_input not between 0 and 1000000)
    or (p_output is not null and p_output not between 0 and 1000000)
    or (p_audio is not null and p_audio not between 0 and 900) then
    raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023';
  end if;
  perform lamthem.admin_record_daily(p_operation,p_model,not p_ok,p_duration,p_input,p_output,p_audio);
end;
$$;

create or replace function public.lamthem_match_snapshot(p_actor uuid,p_job_id uuid,p_radius text,p_mode text,
    p_expand_favorites boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  now_at timestamptz := clock_timestamp();
  response jsonb;
begin
  response := lamthem.match_snapshot(p_actor,p_job_id,p_radius,p_mode,p_expand_favorites,now_at);
  if response->>'status'='ok' then
    -- At room scale these writes are short. Do not change established matching behavior if monitoring is unavailable.
    begin
      insert into lamthem.admin_match_latest as l(job_id,happened_at,eligible)
      values(p_job_id,now_at,coalesce((response#>>'{counts,requirements}')::integer,0))
      on conflict(job_id) do update set happened_at=excluded.happened_at,eligible=excluded.eligible
      where l.happened_at<=excluded.happened_at;
      perform lamthem.admin_record_daily('matching','',false,coalesce((response->>'sql_ms')::numeric,0)::int);
    exception when lock_not_available or deadlock_detected or serialization_failure then null;
    end;
  end if;
  return response;
end;
$$;

revoke all on function lamthem.admin_dashboard(date,date,boolean),lamthem.admin_cron(),
  lamthem.admin_costs(date,date,boolean),lamthem.admin_record_daily(text,text,boolean,integer,bigint,bigint,numeric),
  public.lamthem_record_assist_metrics(text,text,boolean,integer,bigint,bigint,numeric) from public,anon,authenticated,service_role;
grant execute on function public.lamthem_record_assist_metrics(text,text,boolean,integer,bigint,bigint,numeric) to service_role;


-- The default is public product configuration. No other function here has a participant grant.
grant execute on function lamthem.default_search_radius() to authenticated;

create function lamthem.admin_user_summary(p_user uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',p.user_id,'name',p.display_name,'registered',p.created_at,
    'suspended',lamthem.admin_recruitment_blocked(p.user_id),'complete',p.profile_complete,
    'available_until',(select l.ends_at from lamthem.live_availability l where l.user_id=p.user_id
      and l.ends_at>statement_timestamp() and not lamthem.admin_recruitment_blocked(p.user_id)),
    'weekly_days',(select count(*) from lamthem.schedule_rules s where s.user_id=p.user_id and length(s.day_key)=1),
    'upcoming_exceptions',(select count(*) from lamthem.schedule_rules s where s.user_id=p.user_id and length(s.day_key)=10
      and s.day_key>=to_char(statement_timestamp() at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD')),
    'activities',(select coalesce(jsonb_agg(a.name_vi order by c.sort_order,a.sort_order),'[]')
      from lamthem.worker_activities wa join lamthem.activities a on a.id=wa.activity_id
      join lamthem.categories c on c.id=a.category_id where wa.worker_id=p.user_id and wa.active and a.active and c.active),
    'ratings',(select coalesce(jsonb_object_agg(r.subject_role,jsonb_build_object('average',r.average,'count',r.review_count)),'{}')
      from (select * from lamthem.published_review_ratings(array[p.user_id],'worker',statement_timestamp())
            union all select * from lamthem.published_review_ratings(array[p.user_id],'requester',statement_timestamp())) r),
    'jobs_posted',(select count(*) from lamthem.jobs j where j.requester_id=p.user_id and j.state='confirmed'
      and not lamthem.admin_is_recipe(j.id)),
    'assignments',(select count(*) from lamthem.invitations i join lamthem.recruitment_assignments a on a.invitation_id=i.id
      where i.worker_id=p.user_id and not lamthem.admin_is_recipe(i.job_id)),
    'incidents',(select count(*) from lamthem.admin_incident_register c join lamthem.invitations i on i.id=c.invitation_id
      join lamthem.jobs j on j.id=i.job_id where p.user_id in (j.requester_id,i.worker_id) and not lamthem.admin_is_recipe(j.id)))
  from lamthem.profiles p where p.user_id=p_user;
$$;

create function lamthem.admin_job_status(p_job uuid)
returns text language sql stable set search_path = '' as $$
  select case
    when exists(select from lamthem.admin_incident_register c join lamthem.invitations i on i.id=c.invitation_id
      where i.job_id=p_job and c.status not in ('resolved','closed')) then 'disputed'
    when exists(select from lamthem.invitations i join lamthem.recruitment_assignments a on a.invitation_id=i.id
      where i.job_id=p_job and a.cancelled_at is null and a.interruption_at is null and a.work_confirmed_at is null
        and a.work_started_at is not null) then 'working'
    when exists(select from lamthem.job_slots s where s.job_id=p_job and s.ends_at>statement_timestamp()) then
      case when exists(select from lamthem.invitations i join lamthem.recruitment_assignments a on a.invitation_id=i.id
        where i.job_id=p_job and a.cancelled_at is null and a.interruption_at is null) then 'upcoming' else 'recruiting' end
    when exists(select from lamthem.invitations i join lamthem.recruitment_assignments a on a.invitation_id=i.id
      where i.job_id=p_job and a.cancelled_at is null and a.work_confirmed_at is null and a.interruption_decision is distinct from 'agreed') then 'waiting'
    when exists(select from lamthem.invitations i join lamthem.recruitment_assignments a on a.invitation_id=i.id
      where i.job_id=p_job and a.cancelled_at is null and a.work_confirmed_at is not null) then 'completed'
    when exists(select from lamthem.invitations i join lamthem.recruitment_assignments a on a.invitation_id=i.id
      where i.job_id=p_job and a.interruption_decision='agreed') then 'interrupted'
    when exists(select from lamthem.invitations i join lamthem.recruitment_assignments a on a.invitation_id=i.id
      where i.job_id=p_job and a.cancelled_at is not null) then 'cancelled'
    else 'waiting' end;
$$;

create function lamthem.admin_job_summary(p_job uuid,p_detail boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',j.id,'requester',r.display_name,'activity',coalesce(ir.terms->>'activity',a.name_vi),
    'area',loc.area,'mode',j.mode,'headcount',j.headcount,'registered',j.created_at,'status',lamthem.admin_job_status(j.id),
    'filled',seat.n,'first_start',slots.first_start,'last_end',slots.last_end,
    'recipe',lamthem.admin_is_recipe(j.id)) ||
    case when p_detail then jsonb_build_object('slots',slots.list,'invitation_counts',stats.counts,'offers',offers.list,
      'offers_truncated',coalesce(stats.total,0)>100,'stopped_at',ir.stopped_at,
      'planned_vnd',ir.terms->'budget_vnd','individual_vnd',ir.terms->'individual_vnd') else '{}' end
  from lamthem.jobs j left join lamthem.profiles r on r.user_id=j.requester_id
  left join lamthem.activities a on a.id=j.activity_id left join lamthem.job_locations loc on loc.job_id=j.id
  left join lamthem.invitation_recruitments ir on ir.job_id=j.id
  cross join lateral (select count(*) n from lamthem.invitations i join lamthem.recruitment_assignments ra on ra.invitation_id=i.id
    where i.job_id=j.id and ra.cancelled_at is null) seat
  cross join lateral (select min(starts_at) first_start,max(ends_at) last_end,
    case when p_detail then coalesce(jsonb_agg(jsonb_build_object('start',starts_at,'end',ends_at) order by starts_at),'[]') end as list
    from lamthem.job_slots s where s.job_id=j.id) slots
  cross join lateral (select coalesce(jsonb_object_agg(status,n),'{}') counts,coalesce(sum(n),0) total
    from (select lamthem.invitation_state(i.state,i.expires_at,statement_timestamp()) status,count(*) n
        from lamthem.invitations i where p_detail and i.job_id=j.id group by 1) t) stats
  cross join lateral (select coalesce(jsonb_agg(to_jsonb(x) order by x.sent desc,x.invitation_id desc),'[]') as list from (
    select i.id as invitation_id,w.display_name as worker,lamthem.invitation_state(i.state,i.expires_at,statement_timestamp()) as invitation_status,
      i.sent_at as sent,i.decided_at as decided,
      case when ra.invitation_id is not null then lamthem.mission_participation(i.id,false,statement_timestamp())->>'state' end as assignment,
      case when pay.issue_at is not null then 'disputed' when pay.received_at is not null then 'received'
        when pay.declared_at is not null then 'declared' when ra.work_confirmed_at is not null then 'pending' end as payment,
      (select coalesce(jsonb_agg(c.kind order by c.kind),'[]') from lamthem.admin_incident_register c where c.invitation_id=i.id) as incidents,
      (select coalesce(jsonb_agg(to_jsonb(e) order by e.happened_at,e.kind),'[]') from
        (select distinct kind,happened_at from lamthem.invitation_events e where e.invitation_id=i.id) e) as events
    from lamthem.invitations i left join lamthem.profiles w on w.user_id=i.worker_id
    left join lamthem.recruitment_assignments ra on ra.invitation_id=i.id
    left join lamthem.payments pay on pay.invitation_id=i.id where p_detail and i.job_id=j.id
    order by i.sent_at desc,i.id desc limit 100) x) offers
  where j.id=p_job and j.state='confirmed';
$$;

create function lamthem.admin_case_detail(p_invitation uuid,p_kind text,p_detail boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('invitation',c.invitation_id,'kind',c.kind,'reported_at',c.reported_at,'status',c.status,
    'decision',c.decision,'resolved_at',c.resolved_at,'held',c.evidence_hold,'job',i.job_id,'recipe',lamthem.admin_is_recipe(i.job_id),
    'activity',ac.name_vi,'requester',r.display_name,'worker',w.display_name,
    'administrator',case when c.administrator is not null then coalesce(ad.display_name,'Quản trị viên '||left(c.administrator::text,8)) end)
    || case when p_detail then jsonb_build_object('original',c.original,'assigned_to_me',c.administrator=auth.uid(),
      'reports',(select coalesce(jsonb_agg(jsonb_build_object('role',case when p.reporter_id=i.worker_id then 'worker' else 'requester' end,
        'at',p.reported_at,'reason',p.reason,'note',p.note,'received_vnd',p.reported_received_vnd) order by p.reported_at),'[]')
        from lamthem.payment_reports p where c.kind='payment' and p.invitation_id=i.id),
      'agreed_vnd',rterms.terms->'individual_vnd','declared_vnd',case when pay.declared_at is not null then pay.amount_vnd end,
      'interrupted',(select interruption_at is not null from lamthem.recruitment_assignments where invitation_id=i.id),
      'recorded_agreement_vnd',(select min(e.proposed_vnd) from (
        select distinct on (source) proposed_vnd from lamthem.admin_incident_entries a
        where a.invitation_id=i.id and a.kind=c.kind and a.source in ('worker','requester') order by source,id desc) e
        having count(e.proposed_vnd)=2 and min(e.proposed_vnd)=max(e.proposed_vnd)),
      'entries',(select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]') from (
        select a.id,a.source,a.body,a.proposed_vnd,a.created_at,coalesce(pr.display_name,'Quản trị viên') as author
        from lamthem.admin_incident_entries a left join lamthem.profiles pr on pr.user_id=a.author_id
        where a.invitation_id=i.id and a.kind=c.kind order by a.id desc limit 50) e),
      'decisions',(select coalesce(jsonb_agg(to_jsonb(l) order by l.happened_at),'[]') from (
        select x.action,x.reason,x.new_state,x.happened_at from lamthem.admin_journal x
        where x.resource_id=i.id and x.new_state->>'kind'=c.kind
          and x.action in ('case_status','case_resolve') order by x.id desc limit 50) l)) else '{}' end
  from lamthem.admin_incident_register c join lamthem.invitations i on i.id=c.invitation_id
  join lamthem.jobs j on j.id=i.job_id left join lamthem.activities ac on ac.id=j.activity_id
  left join lamthem.profiles r on r.user_id=j.requester_id left join lamthem.profiles w on w.user_id=i.worker_id
  left join lamthem.profiles ad on ad.user_id=c.administrator left join lamthem.payments pay on pay.invitation_id=i.id
  left join lamthem.invitation_recruitments rterms on rterms.job_id=j.id
  where c.invitation_id=p_invitation and c.kind=p_kind;
$$;

create function lamthem.admin_catalogue()
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('activities',items.list) order by c.sort_order),'[]')
  from lamthem.categories c cross join lateral (
    select coalesce(jsonb_agg(to_jsonb(a) order by a.sort_order),'[]') list from lamthem.activities a where a.category_id=c.id
  ) items;
$$;

create function lamthem.admin_product_settings()
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('radius',a.default_radius_m,'coefficient',e.coefficient,'speed',e.speed_kmh,
    'timezone','Asia/Ho_Chi_Minh','chat_hours',48,'review_hours',48,'retention_days_proposed',90,
    'audio_enabled',(select enabled from lamthem.voice_settings where singleton))
  from lamthem.admin_settings a cross join lamthem.departure_eta_settings e where a.singleton and e.singleton;
$$;

create function public.lamthem_admin_read(p_module text,p_filters jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid;
  today date := (statement_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
  from_day date;
  to_day date;
  lo timestamptz;
  hi timestamptz;
  limitation int;
  skip int;
  query text;
  target uuid;
  status_filter text;
  is_recipe boolean;
  rows jsonb;
  result jsonb;
begin
  if p_module is null or p_module not in ('access','overview','users','jobs','incidents','reviews','catalog','costs','settings','journal') then
    raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023';
  end if;
  actor := lamthem.admin_actor(case when p_module='access' then null else p_module end);
  if p_module='access' then return jsonb_build_object('permissions',lamthem.admin_permissions(actor)); end if;
  if jsonb_typeof(p_filters) is distinct from 'object' then raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023'; end if;

  from_day := coalesce(nullif(p_filters->>'from','')::date,today-6);
  to_day := coalesce(nullif(p_filters->>'to','')::date,today);
  limitation := coalesce((p_filters->>'limit')::int,20);
  skip := coalesce((p_filters->>'offset')::int,0);
  query := lower(trim(coalesce(p_filters->>'q','')));
  target := nullif(p_filters->>'id','')::uuid;
  status_filter := nullif(p_filters->>'status','');
  is_recipe := coalesce((p_filters->>'recipe')::boolean,false);
  if from_day>to_day or to_day-from_day>365 or from_day<'2000-01-01' or to_day>'2100-01-01'
    or limitation not between 1 and 50 or skip not between 0 and 100000 or char_length(query)>120 then
    raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023';
  end if;
  lo := from_day::timestamp at time zone 'Asia/Ho_Chi_Minh';
  hi := (to_day+1)::timestamp at time zone 'Asia/Ho_Chi_Minh';

  case p_module
    when 'overview' then
      result := lamthem.admin_dashboard(from_day,to_day,is_recipe);
      if 'costs'=any(lamthem.admin_permissions(actor)) then
        result := result || jsonb_build_object('technical',lamthem.admin_costs(from_day,to_day,false));
      end if;
      return result;
    when 'catalog' then return lamthem.admin_catalogue();
    when 'costs' then return lamthem.admin_costs(from_day,to_day);
    when 'settings' then return lamthem.admin_product_settings();
    when 'users' then
      if target is not null then return lamthem.admin_user_summary(target); end if;
      select coalesce(jsonb_agg(lamthem.admin_user_summary(p.user_id) order by p.created_at desc,p.user_id desc),'[]')
      into rows from (select p.user_id,p.created_at from lamthem.profiles p
        where (query='' or strpos(lower(p.display_name),query)>0 or p.user_id::text=query)
          and (status_filter is null or lamthem.admin_recruitment_blocked(p.user_id)=(status_filter='suspended'))
        order by p.created_at desc,p.user_id desc limit limitation+1 offset skip) p;
    when 'jobs' then
      if target is not null then return lamthem.admin_job_summary(target,true); end if;
      select coalesce(jsonb_agg(lamthem.admin_job_summary(j.id,false) order by j.created_at desc,j.id desc),'[]')
      into rows from (
        select j.id,j.created_at from lamthem.jobs j
        left join lamthem.profiles p on p.user_id=j.requester_id
        left join lamthem.activities a on a.id=j.activity_id
        where j.state='confirmed' and j.created_at>=lo and j.created_at<hi and lamthem.admin_is_recipe(j.id)=is_recipe
        and (query='' or j.id::text=query or strpos(lower(p.display_name),query)>0 or strpos(lower(a.name_vi),query)>0)
        and (nullif(p_filters->>'activity','') is null or a.id::text=p_filters->>'activity'
          or strpos(lower(a.name_vi),lower(p_filters->>'activity'))>0)
        and (nullif(p_filters->>'requester','') is null or strpos(lower(p.display_name),lower(p_filters->>'requester'))>0
          or j.requester_id::text=p_filters->>'requester')
        and (nullif(p_filters->>'worker','') is null or exists(select from lamthem.invitations i
          join lamthem.recruitment_assignments ra on ra.invitation_id=i.id left join lamthem.profiles w on w.user_id=i.worker_id
          where i.job_id=j.id and (i.worker_id::text=p_filters->>'worker' or strpos(lower(w.display_name),lower(p_filters->>'worker'))>0)))
        and (status_filter is null or lamthem.admin_job_status(j.id)=status_filter)
        and (not coalesce((p_filters->>'dispute')::boolean,false) or exists(select from lamthem.invitations i
          join lamthem.admin_incident_register c on c.invitation_id=i.id where i.job_id=j.id))
        order by j.created_at desc,j.id desc limit limitation+1 offset skip) j;
    when 'incidents' then
      if target is not null then return lamthem.admin_case_detail(target,p_filters->>'kind',true); end if;
      select coalesce(jsonb_agg(lamthem.admin_case_detail(c.invitation_id,c.kind,false) order by c.reported_at desc,c.invitation_id desc,c.kind),'[]')
      into rows from (select c.invitation_id,c.kind,c.reported_at
        from lamthem.admin_incident_register c join lamthem.invitations i on i.id=c.invitation_id
        left join lamthem.profiles w on w.user_id=i.worker_id join lamthem.jobs j on j.id=i.job_id
        left join lamthem.profiles r on r.user_id=j.requester_id
        where c.reported_at>=lo and c.reported_at<hi and lamthem.admin_is_recipe(i.job_id)=is_recipe
          and (status_filter is null or c.status=status_filter)
          and (query='' or c.invitation_id::text=query or i.job_id::text=query
            or strpos(lower(w.display_name),query)>0 or strpos(lower(r.display_name),query)>0)
          and (nullif(p_filters->>'kind','') is null or c.kind=p_filters->>'kind')
        order by c.reported_at desc,c.invitation_id desc,c.kind limit limitation+1 offset skip) c;
    when 'reviews' then
      select coalesce(jsonb_agg(to_jsonb(p) order by p.publish_at desc,p.invitation_id desc,p.author_id desc),'[]')
      into rows from (select r.invitation_id,r.author_id,r.subject_role,r.stars,r.publish_at,r.job_id,r.recipe,
          subject.display_name as subject,author.display_name as author,flag.status
        from lamthem.admin_visible_reviews r left join lamthem.profiles subject on subject.user_id=r.subject_id
        left join lamthem.profiles author on author.user_id=r.author_id
        left join lamthem.admin_review_flags flag using(invitation_id,author_id)
        where r.recipe=is_recipe and r.publish_at>=lo and r.publish_at<hi
        and (status_filter is null or r.subject_role=status_filter)
        and (query='' or r.invitation_id::text=query or r.job_id::text=query or strpos(lower(subject.display_name),query)>0)
        order by r.publish_at desc,r.invitation_id desc,r.author_id desc limit limitation+1 offset skip) p;
    when 'journal' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id desc),'[]') into rows from (
        select j.id,coalesce(p.display_name,left(j.actor_id::text,8)) as actor,j.action,
          j.resource_id,j.reason,j.old_state,j.new_state,j.happened_at
        from lamthem.admin_journal j left join lamthem.profiles p on p.user_id=j.actor_id
        where j.happened_at>=lo and j.happened_at<hi and (query='' or j.resource_id::text=query or strpos(j.action,query)>0)
        order by j.id desc limit limitation+1 offset skip) x;
  end case;
  result := jsonb_build_object('rows',coalesce((select jsonb_agg(e order by ordinality)
    from jsonb_array_elements(rows) with ordinality as entries(e,ordinality) where ordinality<=limitation),'[]'),
    'has_more',jsonb_array_length(rows)>limitation,'offset',skip,'limit',limitation);
  return result;
end;
$$;


create function lamthem.admin_materialize_case(p_target uuid,p_kind text)
returns lamthem.admin_incidents language plpgsql set search_path = '' as $$
declare incident lamthem.admin_incidents%rowtype;
begin
  select c.* into incident from lamthem.admin_incidents c
  where c.invitation_id=p_target and c.kind=p_kind for update;
  if not found then
    insert into lamthem.admin_incidents(invitation_id,kind,reported_at,original)
    select invitation_id,kind,reported_at,original from lamthem.admin_incident_register
    where invitation_id=p_target and kind=p_kind
    on conflict(invitation_id,kind) do nothing;
    select c.* into incident from lamthem.admin_incidents c
    where c.invitation_id=p_target and c.kind=p_kind for update;
  end if;
  if not found then raise exception 'LAMTHEM_ADMIN_NOT_FOUND' using errcode='P0002'; end if;
  return incident;
end;
$$;

create function lamthem.admin_resolve_case(p_target uuid,p_kind text,p_decision text,p_when timestamptz)
returns jsonb language plpgsql set search_path = '' as $$
declare
  assignment lamthem.recruitment_assignments%rowtype;
  offer lamthem.invitations%rowtype;
  released jsonb := '[]';
  moment timestamptz;
begin
  select * into offer from lamthem.invitations where id=p_target and state='accepted';
  if not found then raise exception 'LAMTHEM_ADMIN_CONFLICT' using errcode='55000'; end if;
  perform 1 from lamthem.jobs where id=offer.job_id and state='confirmed' for no key update;
  if not found then raise exception 'LAMTHEM_ADMIN_CONFLICT' using errcode='55000'; end if;
  select * into assignment from lamthem.recruitment_assignments where invitation_id=p_target for no key update;
  moment := greatest(p_when,clock_timestamp());
  if assignment.invitation_id is null or assignment.cancelled_at is not null or assignment.work_confirmed_at is not null
     or exists(select from lamthem.reviews r where r.invitation_id=p_target)
     or exists(select from lamthem.review_assignments v where v.invitation_id=p_target and v.opened_at is not null) then
    raise exception 'LAMTHEM_ADMIN_CONFLICT' using errcode='55000';
  end if;
  if not exists(select from lamthem.admin_incident_entries e where e.invitation_id=p_target and e.kind=p_kind and e.source='worker')
     or not exists(select from lamthem.admin_incident_entries e where e.invitation_id=p_target and e.kind=p_kind and e.source='requester') then
    raise exception 'LAMTHEM_ADMIN_STATEMENTS_REQUIRED' using errcode='55000';
  end if;
  if p_kind='work' and p_decision='work_established'
     and assignment.work_disputed_at is not null and assignment.interruption_at is null
     and assignment.work_reported_at >= (select max(ends_at) from lamthem.job_slots where job_id=offer.job_id) then
    -- The original dispute is kept in the administrative record before clearing the live transition flags.
    update lamthem.recruitment_assignments set work_confirmed_at=moment,work_disputed_at=null,work_dispute_reason=null
    where invitation_id=p_target;
  elsif p_kind='interruption' and p_decision='interruption_established' and assignment.interruption_decision='disputed' then
    with removed as (
      delete from lamthem.match_bookings where job_id=offer.job_id and worker_id=offer.worker_id and starts_at>moment
      returning starts_at,ends_at
    ) select coalesce(jsonb_agg(jsonb_build_object('start',starts_at,'end',ends_at) order by starts_at),'[]') into released from removed;
    update lamthem.recruitment_assignments
      set interruption_decision='agreed',interruption_resolved_at=moment,interruption_dispute_reason=null,interruption_released_slots=released
      where invitation_id=p_target;
  else
    raise exception 'LAMTHEM_ADMIN_CONFLICT' using errcode='55000';
  end if;
  update lamthem.mission_reminders set processed_at=moment where invitation_id=p_target and processed_at is null;
  return jsonb_build_object('at',moment,'released_slots',jsonb_array_length(released),
    'review_opened_at',(select opened_at from lamthem.review_assignments where invitation_id=p_target));
end;
$$;

create function lamthem.admin_validate_catalogue_list(p_data jsonb,p_key text,p_max int)
returns text[] language plpgsql immutable set search_path = '' as $$
declare result text[];
begin
  if jsonb_typeof(p_data->p_key) is distinct from 'array' or jsonb_array_length(p_data->p_key)>p_max then
    raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023';
  end if;
  if exists(select from jsonb_array_elements(p_data->p_key) t where jsonb_typeof(t) <> 'string'
    or char_length(btrim(t #>> '{}')) not between 1 and 150) then
    raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023';
  end if;
  select coalesce(array_agg(distinct btrim(v)),'{}') into result from jsonb_array_elements_text(p_data->p_key) v;
  return result;
end;
$$;

create function lamthem.admin_catalogue_change(p_target uuid,p_data jsonb)
returns table(resource_id uuid,old_state jsonb,new_state jsonb) language plpgsql set search_path = '' as $$
declare
  kind text := p_data->>'kind';
  label text := trim(p_data->>'name_vi');
  details text := trim(coalesce(p_data->>'description_vi',''));
  code_in text := trim(p_data->>'code');
  parent uuid := nullif(p_data->>'category_id','')::uuid;
  order_in smallint := (p_data->>'sort_order')::smallint;
  enabled boolean := (p_data->>'active')::boolean;
  examples_in text[] := lamthem.admin_validate_catalogue_list(p_data,'examples',10);
  synonyms_in text[] := lamthem.admin_validate_catalogue_list(p_data,'synonyms',12);
  cat lamthem.categories%rowtype;
  act lamthem.activities%rowtype;
  used_order smallint;
  shifted uuid;
begin
  if kind is null or kind not in ('category','activity') or coalesce(char_length(label),0) not between 2 and 100
    or char_length(details)>500 or order_in is null or order_in not between 1 and 30000 or enabled is null
    or (p_target is null and (code_in is null or code_in !~ '^[a-z][a-z0-9_]{1,39}$')) then
    raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('lamthem-catalogue',0));
  if kind='category' then
    if p_target is null then
      insert into lamthem.categories(code,name_vi,active,sort_order,description_vi,examples,synonyms)
        values(code_in,label,enabled,order_in,details,examples_in,synonyms_in) returning * into cat;
    else
      select * into cat from lamthem.categories where id=p_target for update;
      if not found then raise exception 'LAMTHEM_ADMIN_NOT_FOUND' using errcode='P0002'; end if;
      old_state:=to_jsonb(cat);
      used_order:=cat.sort_order;
      if used_order<>order_in and exists(select from lamthem.categories where sort_order=order_in) then
        update lamthem.categories set sort_order=-32768 where id=p_target;
        update lamthem.categories set sort_order=used_order where sort_order=order_in returning id into shifted;
      end if;
      update lamthem.categories set name_vi=label,active=enabled,sort_order=order_in,
        description_vi=details,examples=examples_in,synonyms=synonyms_in where id=p_target returning * into cat;
    end if;
    resource_id:=cat.id;
    new_state:=to_jsonb(cat);
  else
    if p_target is null then
      if parent is null or not exists(select from lamthem.categories where id=parent) then
        raise exception 'LAMTHEM_ADMIN_NOT_FOUND' using errcode='P0002';
      end if;
      insert into lamthem.activities(category_id,code,name_vi,active,sort_order,description_vi,examples,synonyms)
        values(parent,code_in,label,enabled,order_in,details,examples_in,synonyms_in) returning * into act;
    else
      select * into act from lamthem.activities where id=p_target for update;
      if not found then raise exception 'LAMTHEM_ADMIN_NOT_FOUND' using errcode='P0002'; end if;
      old_state:=to_jsonb(act);
      used_order:=act.sort_order;
      parent:=act.category_id;
      if used_order<>order_in and exists(select from lamthem.activities where category_id=parent and sort_order=order_in) then
        update lamthem.activities set sort_order=-32768 where id=p_target;
        update lamthem.activities set sort_order=used_order where category_id=parent and sort_order=order_in returning id into shifted;
      end if;
      update lamthem.activities set name_vi=label,active=enabled,sort_order=order_in,
        description_vi=details,examples=examples_in,synonyms=synonyms_in where id=p_target returning * into act;
    end if;
    resource_id:=act.id;
    new_state:=to_jsonb(act);
  end if;
  if shifted is not null then
    old_state:=old_state||jsonb_build_object('reordered_id',shifted,'reordered_sort_order',order_in);
    new_state:=new_state||jsonb_build_object('reordered_id',shifted,'reordered_sort_order',used_order);
  end if;
  return next;
end;
$$;

-- Both chat permissions and leases are checked for each explicit read. No direct table grants,
-- reusable signed link, subscription or global chat search is created.
create function lamthem.admin_evidence_access(p_invitation uuid,p_kind text)
returns uuid language plpgsql stable set search_path = '' as $$
declare actor uuid := lamthem.admin_actor('evidence');
begin
  if not exists(select from lamthem.admin_evidence_grants g join lamthem.admin_incidents i using(invitation_id,kind)
    where g.administrator=actor and g.invitation_id=p_invitation and g.kind=p_kind and g.expires_at>statement_timestamp()
      and i.administrator=actor and i.status not in ('new','resolved','closed') and i.evidence_hold) then
    raise exception 'LAMTHEM_ADMIN_DENIED' using errcode='42501';
  end if;
  return actor;
end;
$$;

create function public.lamthem_admin_evidence_read(p_invitation uuid,p_kind text,p_message bigint default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare actor uuid := lamthem.admin_evidence_access(p_invitation,p_kind); result jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(m) order by m.id),'[]') into result from (
    select c.id,c.created_at,c.body,c.photo_path is not null as photo,
      case when c.sender_id=t.worker_id then 'worker' else 'requester' end as source
    from lamthem.chat_messages c join lamthem.chat_threads t using(invitation_id)
    where c.invitation_id=p_invitation and (p_message is null or c.id=p_message)
    order by c.id desc limit 25
  ) m;
  insert into lamthem.admin_journal(actor_id,action,resource_id,reason,new_state)
  select actor,'evidence_read',p_invitation,g.reason,
    jsonb_build_object('kind',p_kind,'message_id',p_message,'count',jsonb_array_length(result))
  from lamthem.admin_evidence_grants g where g.administrator=actor and g.invitation_id=p_invitation and g.kind=p_kind;
  return result;
end;
$$;

create function public.lamthem_admin_chat_asset(p_invitation uuid,p_kind text,p_message bigint)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare actor uuid := lamthem.admin_evidence_access(p_invitation,p_kind); path text;
begin
  select m.photo_path into path from lamthem.chat_messages m where m.invitation_id=p_invitation and m.id=p_message;
  if path is null then raise exception 'LAMTHEM_ADMIN_NOT_FOUND' using errcode='P0002'; end if;
  insert into lamthem.admin_journal(actor_id,action,resource_id,reason,new_state)
  select actor,'evidence_photo',p_invitation,g.reason,jsonb_build_object('kind',p_kind,'message_id',p_message)
  from lamthem.admin_evidence_grants g where g.administrator=actor and g.invitation_id=p_invitation and g.kind=p_kind;
  return path;
end;
$$;

create function public.lamthem_admin_write(p_action text,p_target uuid,p_data jsonb,p_reason text,p_request_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid;
  required text;
  prior lamthem.admin_journal%rowtype;
  token bytea;
  now_at timestamptz := clock_timestamp();
  reason text := trim(p_reason);
  affected uuid := p_target;
  old_state jsonb := '{}';
  new_state jsonb := '{}';
  value text;
  body text;
  received numeric;
  next_status text;
  case_kind text := p_data->>'kind';
  subject uuid;
  minutes integer;
  coefficient_in numeric;
  speed numeric;
  radius integer;
  incident lamthem.admin_incidents%rowtype;
begin
  required := case
    when p_action='suspend' then 'suspend'
    when p_action='settings' then 'edit_settings'
    when p_action='catalogue' then 'edit_catalog'
    when p_action='review_flag' then 'flag_review'
    when p_action in ('case_status','case_entry') then 'casework'
    when p_action='case_resolve' then 'resolve'
    when p_action='evidence_grant' then 'evidence' end;
  if required is null then raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023'; end if;
  if auth.uid() is not null then
    perform pg_advisory_xact_lock_shared(hashtextextended('lamthem-membership:'||auth.uid(),0));
  end if;
  actor := lamthem.admin_actor(required);
  if p_request_id is null or coalesce(char_length(reason),0) not between 3 and 500
    or jsonb_typeof(p_data) is distinct from 'object' or pg_column_size(p_data)>12000
    or (p_target is null and p_action not in ('settings','catalogue')) then
    raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023';
  end if;
  token := sha256(convert_to(jsonb_build_array(p_action,p_target,p_data,reason)::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended('lamthem-administration:'||actor||':'||p_request_id,0));
  select * into prior from lamthem.admin_journal j where j.actor_id=actor and j.request_id=p_request_id;
  if found then
    if prior.fingerprint is distinct from token then raise exception 'LAMTHEM_ADMIN_CONFLICT' using errcode='55000'; end if;
    return prior.new_state;
  end if;

  if p_action='suspend' then
    if jsonb_typeof(p_data->'suspended') is distinct from 'boolean' or not exists(select from lamthem.profiles where user_id=p_target) then
      raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('lamthem-suspension:'||p_target,0));
    old_state := jsonb_build_object('suspended',lamthem.admin_recruitment_blocked(p_target));
    insert into lamthem.match_worker_status(worker_id,suspended) values(p_target,(p_data->>'suspended')::boolean)
      on conflict(worker_id) do update set suspended=excluded.suspended;
    new_state := jsonb_build_object('suspended',lamthem.admin_recruitment_blocked(p_target));
  elsif p_action='settings' then
    radius := (p_data->>'radius')::integer;
    coefficient_in := (p_data->>'coefficient')::numeric;
    speed := (p_data->>'speed')::numeric;
    if radius is null or radius not in (1000,3000,5000,10000,15000,20000)
      or coefficient_in is null or coefficient_in not between 1 and 3 or scale(coefficient_in)>3
      or speed is null or speed not between 1 and 120 or scale(speed)>2 then
      raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023';
    end if;
    perform 1 from lamthem.admin_settings where singleton for update;
    old_state := lamthem.admin_product_settings();
    update lamthem.admin_settings set default_radius_m=radius where singleton;
    update lamthem.departure_eta_settings set coefficient=coefficient_in, speed_kmh=speed where singleton;
    new_state := lamthem.admin_product_settings();
  elsif p_action='catalogue' then
    select c.resource_id,coalesce(c.old_state,'{}'),c.new_state into affected,old_state,new_state
    from lamthem.admin_catalogue_change(p_target,p_data) c;
  elsif p_action='review_flag' then
    subject := (p_data->>'author')::uuid;
    value := p_data->>'status';
    if value is null or value not in ('flagged','reviewed') or not exists(select from lamthem.admin_visible_reviews r
      where r.invitation_id=p_target and r.author_id=subject and not r.recipe) then
      raise exception 'LAMTHEM_ADMIN_NOT_FOUND' using errcode='P0002';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('lamthem-review-report:'||p_target||':'||subject,0));
    old_state := coalesce((select jsonb_build_object('author',subject,'status',f.status) from lamthem.admin_review_flags f
      where f.invitation_id=p_target and f.author_id=subject),'{}');
    insert into lamthem.admin_review_flags(invitation_id,author_id,status) values(p_target,subject,value)
      on conflict(invitation_id,author_id) do update set status=excluded.status;
    new_state := jsonb_build_object('author',subject,'status',value);
  else
    incident := lamthem.admin_materialize_case(p_target,case_kind);
    old_state := jsonb_build_object('kind',case_kind,'status',incident.status,'decision',incident.decision,'administrator',incident.administrator);
    if p_action='case_status' then
      next_status := p_data->>'status';
      if next_status is null or not (
          (incident.status in ('new','reviewing','waiting') and next_status in ('reviewing','waiting'))
          or (incident.status='resolved' and next_status='closed'))
        then raise exception 'LAMTHEM_ADMIN_CONFLICT' using errcode='55000'; end if;
      update lamthem.admin_incidents set status=next_status,administrator=actor
        where invitation_id=p_target and lamthem.admin_incidents.kind=incident.kind;
      if incident.administrator is distinct from actor then
        delete from lamthem.admin_evidence_grants g where g.invitation_id=p_target and g.kind=incident.kind;
      end if;
      new_state := jsonb_build_object('kind',case_kind,'status',next_status,'administrator',actor);
    elsif p_action='case_entry' then
      value := p_data->>'source';
      body := trim(p_data->>'body');
      received := nullif(p_data->>'proposed_vnd','')::numeric;
      if incident.status in ('resolved','closed') or value is null or value not in ('internal','requester','worker','financial_proposal')
        or coalesce(char_length(body),0) not between 3 and 2000
        or (value='financial_proposal' and (case_kind<>'payment' or received is null or received<>trunc(received) or received not between 0 and 9007199254740991))
        or (received is not null and value<>'financial_proposal' and (case_kind<>'payment' or value='internal'
            or received<>trunc(received) or received not between 0 and 9007199254740991
            or not exists(select from lamthem.recruitment_assignments where invitation_id=p_target and interruption_at is not null))) then
        raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023';
      end if;
      insert into lamthem.admin_incident_entries(invitation_id,kind,author_id,source,body,proposed_vnd)
      values(p_target,case_kind,actor,value,body,received);
      new_state := jsonb_build_object('kind',case_kind,'source',value);
    elsif p_action='case_resolve' then
      value := p_data->>'decision';
      if incident.status not in ('reviewing','waiting') or not coalesce((case_kind='work' and value='work_established')
        or (case_kind='interruption' and value='interruption_established') or (case_kind='payment' and value='documented'),false) then
        raise exception 'LAMTHEM_ADMIN_CONFLICT' using errcode='55000';
      end if;
      if case_kind<>'payment' then new_state:=lamthem.admin_resolve_case(p_target,case_kind,value,now_at); end if;
      update lamthem.admin_incidents
        set status='resolved',decision=value,resolved_at=coalesce((new_state->>'at')::timestamptz,clock_timestamp()),administrator=actor
        where invitation_id=p_target and lamthem.admin_incidents.kind=incident.kind;
      new_state := new_state || jsonb_build_object('kind',case_kind,'status','resolved','decision',value);
      delete from lamthem.admin_evidence_grants g where g.invitation_id=p_target and g.kind=incident.kind;
    else
      minutes := (p_data->>'minutes')::integer;
      if incident.status not in ('reviewing','waiting') or incident.administrator is distinct from actor or not incident.evidence_hold
        or minutes is null or minutes not between 1 and 60 or not exists(select from lamthem.chat_threads where invitation_id=p_target) then
        raise exception 'LAMTHEM_ADMIN_CONFLICT' using errcode='55000';
      end if;
      insert into lamthem.admin_evidence_grants(administrator,invitation_id,kind,reason,expires_at)
        values(actor,p_target,case_kind,reason,clock_timestamp()+make_interval(mins=>minutes))
        on conflict(administrator,invitation_id,kind) do update set reason=excluded.reason,expires_at=excluded.expires_at
        returning jsonb_build_object('kind',lamthem.admin_evidence_grants.kind,'expires_at',expires_at) into new_state;
    end if;
  end if;
  insert into lamthem.admin_journal(actor_id,action,resource_id,reason,old_state,new_state,request_id,fingerprint)
    values(actor,p_action,affected,reason,old_state,new_state,p_request_id,token);
  return new_state;
end;
$$;

revoke all on function lamthem.admin_user_summary(uuid),lamthem.admin_job_status(uuid),lamthem.admin_job_summary(uuid,boolean),
  lamthem.admin_case_detail(uuid,text,boolean),lamthem.admin_catalogue(),lamthem.admin_product_settings(),
  lamthem.admin_materialize_case(uuid,text),lamthem.admin_resolve_case(uuid,text,text,timestamptz),
  lamthem.admin_validate_catalogue_list(jsonb,text,int),lamthem.admin_catalogue_change(uuid,jsonb),
  lamthem.admin_evidence_access(uuid,text),public.lamthem_admin_read(text,jsonb),public.lamthem_admin_write(text,uuid,jsonb,text,uuid),
  public.lamthem_admin_evidence_read(uuid,text,bigint),public.lamthem_admin_chat_asset(uuid,text,bigint)
  from public,anon,authenticated,service_role;
grant execute on function public.lamthem_admin_read(text,jsonb),public.lamthem_admin_write(text,uuid,jsonb,text,uuid),
  public.lamthem_admin_evidence_read(uuid,text,bigint),public.lamthem_admin_chat_asset(uuid,text,bigint) to authenticated;

commit;
