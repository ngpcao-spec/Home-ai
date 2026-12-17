begin;

set local lock_timeout = '250ms';

create table lamthem.payments (
  invitation_id uuid primary key references lamthem.recruitment_assignments(invitation_id),
  amount_vnd bigint not null check (amount_vnd between 1 and 9007199254740991),
  method text check (method in ('cash','bank_transfer')),
  declared_by uuid,
  declared_at timestamptz,
  received_by uuid,
  received_at timestamptz,
  issue_at timestamptz,
  check (num_nonnulls(method,declared_by,declared_at) in (0,3)),
  check (num_nonnulls(received_by,received_at) in (0,2)),
  check (declared_at is not null or issue_at is not null),
  check (received_at is null or (declared_at is not null and received_at >= declared_at and issue_at is null)),
  check (issue_at is null or declared_at is null or issue_at >= declared_at)
);

create table lamthem.payment_qr_shares (
  invitation_id uuid primary key references lamthem.recruitment_assignments(invitation_id),
  shared_at timestamptz not null default clock_timestamp()
);

create table lamthem.payment_reports (
  invitation_id uuid not null references lamthem.payments(invitation_id),
  reporter_id uuid not null,
  reported_at timestamptz not null,
  reason text not null check (reason in ('not_received','amount_differs','disagreement','interrupted','other')),
  note text check (char_length(trim(note)) between 1 and 500),
  reported_received_vnd bigint check (reported_received_vnd is null or (reported_received_vnd between 0 and 9007199254740991
    and reason in ('amount_differs','disagreement','interrupted'))),
  primary key (invitation_id,reporter_id)
);

-- Register only independently verified test jobs. Participant requests cannot change this registry.
create table lamthem.payment_recipe_jobs (
  job_id uuid primary key references lamthem.jobs(id),
  registered_at timestamptz not null default clock_timestamp()
);

alter table lamthem.payment_reports enable row level security;
alter table lamthem.payment_reports force row level security;
alter table lamthem.payment_recipe_jobs enable row level security;
alter table lamthem.payment_recipe_jobs force row level security;
alter table lamthem.payments enable row level security;
alter table lamthem.payments force row level security;
alter table lamthem.payment_qr_shares enable row level security;
alter table lamthem.payment_qr_shares force row level security;
revoke all on lamthem.payments,lamthem.payment_reports,lamthem.payment_recipe_jobs,lamthem.payment_qr_shares
  from public,anon,authenticated,service_role;

-- The amount comes from the immutable recruitment snapshot covering every confirmed time slot.
create view lamthem.payment_assignments with (security_invoker=true) as
  select i.id as invitation_id,i.job_id,j.requester_id,i.worker_id,p.display_name as worker_name,
    employer.display_name as requester_name,r.terms,a.cancelled_at,
    coalesce(a.work_confirmed_at,a.interruption_at) as history_at,
    recipe.job_id is not null as recipe,
    (i.state='accepted' and j.state='confirmed' and a.interruption_at is not null and a.cancelled_at is null
      and coalesce((r.terms->>'individual_vnd')::bigint between 1 and 9007199254740991,false)) as interrupted,
    (r.terms->>'individual_vnd')::bigint as planned_vnd,
    (i.state='accepted' and j.state='confirmed' and a.work_confirmed_at is not null
      and a.cancelled_at is null and a.work_disputed_at is null and a.interruption_at is null
      and coalesce((r.terms->>'individual_vnd')::bigint between 1 and 9007199254740991,false)) as payable
  from lamthem.recruitment_assignments a
  join lamthem.invitations i on i.id=a.invitation_id
  join lamthem.jobs j on j.id=i.job_id
  join lamthem.invitation_recruitments r on r.job_id=j.id
  left join lamthem.payment_recipe_jobs recipe on recipe.job_id=j.id
  left join lamthem.profiles p on p.user_id=i.worker_id
  left join lamthem.profiles employer on employer.user_id=j.requester_id;
revoke all on lamthem.payment_assignments from public,anon,authenticated,service_role;

create function lamthem.payment_details(p_assignment lamthem.payment_assignments,p_actor uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'invitation',p_assignment.invitation_id,'job',p_assignment.job_id,
    'counterparty',case when p_actor=p_assignment.requester_id then p_assignment.worker_name else p_assignment.requester_name end,
    'role',case when p_actor=p_assignment.requester_id then 'requester' else 'worker' end,
    'activity',p_assignment.terms->>'activity','area',p_assignment.terms->>'area','slots',p_assignment.terms->'slots',
    'recipe',p_assignment.recipe,'interrupted',p_assignment.interrupted,
    'planned_vnd',p_assignment.planned_vnd::text,'declared_vnd',case when p.declared_at is not null then p.amount_vnd::text end,
    'received_vnd',case when p.received_at is not null then p.amount_vnd::text end,
    'method',p.method,'declared_at',p.declared_at,'received_at',p.received_at,'closed_at',p.received_at,
    'state',case when p.issue_at is not null then 'issue' when p.received_at is not null then 'confirmed'
      when p.declared_at is not null then 'declared' when p_assignment.payable then 'unpaid' else 'blocked' end,
    'may_report',(p_assignment.payable or p_assignment.interrupted) and p.received_at is null
      and not coalesce(reports.actor_reported,false),
    'reports',coalesce(reports.items,'[]'::jsonb),
    'qr_shared',s.invitation_id is not null and q.name is not null and p_assignment.payable
      and p.issue_at is null and p.received_at is null,
    'has_bank_qr',case when p_actor=p_assignment.worker_id then q.name is not null end)
  from (values (p_assignment.invitation_id)) target(id)
  left join lamthem.payments p on p.invitation_id=target.id
  left join lateral (
    select jsonb_agg(jsonb_build_object('kind',r.reason,'note',r.note,'at',r.reported_at,
      'received_vnd',r.reported_received_vnd::text,'role',case when r.reporter_id=p_assignment.worker_id then 'worker' else 'requester' end)
      order by r.reported_at,r.reporter_id) as items,bool_or(r.reporter_id=p_actor) as actor_reported
    from lamthem.payment_reports r where r.invitation_id=target.id
  ) reports on true
  left join lamthem.payment_qr_shares s on s.invitation_id=target.id
  left join storage.objects q on q.bucket_id='lamthem-bank-qr' and q.name=p_assignment.worker_id::text||'/qr.png';
$$;

create function lamthem.payment_read(p_owner uuid,p_invitation uuid,p_job uuid,p_before uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  assignment lamthem.payment_assignments%rowtype;
  frozen_terms jsonb;
  result jsonb;
  local_month timestamp := date_trunc('month',statement_timestamp() at time zone 'Asia/Ho_Chi_Minh');
  month_start timestamptz := local_month at time zone 'Asia/Ho_Chi_Minh';
  next_month timestamptz := (local_month + interval '1 month') at time zone 'Asia/Ho_Chi_Minh';
begin
  if num_nonnulls(p_invitation,p_job,p_before)>1 then
    raise exception using errcode='22023',message='LAMTHEM_PAYMENT_INVALID';
  end if;
  if p_invitation is not null then
    select * into assignment from lamthem.payment_assignments a
      where a.invitation_id=p_invitation and actor in (a.requester_id,a.worker_id);
    if not found then raise exception using errcode='42501',message='LAMTHEM_PAYMENT_FORBIDDEN'; end if;
    result := jsonb_build_object('payment',lamthem.payment_details(assignment,actor));
  elsif p_job is not null then
    select r.terms into frozen_terms from lamthem.jobs j join lamthem.invitation_recruitments r on r.job_id=j.id
      where j.id=p_job and j.requester_id=actor and j.state='confirmed';
    if not found then raise exception using errcode='42501',message='LAMTHEM_PAYMENT_FORBIDDEN'; end if;
    select jsonb_build_object('activity',frozen_terms->>'activity','planned_vnd',frozen_terms->>'budget_vnd',
      'declared_vnd',coalesce(sum(p.amount_vnd) filter (where p.declared_at is not null),0)::text,
      'received_vnd',coalesce(sum(p.amount_vnd) filter (where p.received_at is not null),0)::text,
      'remaining_vnd',coalesce(sum(a.planned_vnd) filter (where a.payable and p.declared_at is null and p.issue_at is null),0)::text,
      'confirmed_count',count(p.received_at),'assignment_count',count(*),
      'awaiting_count',count(*) filter (where p.declared_at is not null and p.received_at is null and p.issue_at is null),
      'issue_count',count(p.issue_at),
      'recipe',exists(select from lamthem.payment_recipe_jobs where job_id=p_job),
      'closed',count(*)>0 and count(*)=count(p.received_at),
      'assignments',coalesce(jsonb_agg(lamthem.payment_details(a,actor) order by a.worker_name,a.invitation_id),'[]'::jsonb))
    into result
    from lamthem.payment_assignments a left join lamthem.payments p on p.invitation_id=a.invitation_id
    where a.job_id=p_job and a.cancelled_at is null;
    result := jsonb_build_object('summary',result);
  else
    if p_before is not null then
      select * into assignment from lamthem.payment_assignments a
        where a.invitation_id=p_before and a.worker_id=actor and (a.payable or a.interrupted);
      if not found then raise exception using errcode='42501',message='LAMTHEM_PAYMENT_FORBIDDEN'; end if;
    end if;
    with entries as materialized (
      select a.invitation_id,a.history_at,a.planned_vnd,a.payable,a.recipe,p.amount_vnd,p.declared_at,p.received_at,p.issue_at
      from lamthem.payment_assignments a left join lamthem.payments p on p.invitation_id=a.invitation_id
      where a.worker_id=actor and (a.payable or a.interrupted)
    ), page as (
      select invitation_id,history_at from entries
      where p_before is null or (history_at,invitation_id)<(assignment.history_at,assignment.invitation_id)
      order by history_at desc,invitation_id desc limit 21
    )
    select jsonb_build_object(
      'month_vnd',coalesce(sum(amount_vnd) filter (where not recipe and received_at>=month_start and received_at<next_month),0)::text,
      'total_vnd',coalesce(sum(amount_vnd) filter (where not recipe and received_at is not null),0)::text,
      'recipe_vnd',coalesce(sum(amount_vnd) filter (where recipe and received_at is not null),0)::text,
      'awaiting_vnd',coalesce(sum(amount_vnd) filter (where not recipe and declared_at is not null and received_at is null and issue_at is null),0)::text,
      'unpaid_vnd',coalesce(sum(planned_vnd) filter (where not recipe and payable and declared_at is null and issue_at is null),0)::text,
      'issue_count',count(issue_at) filter (where not recipe),
      'more',(select count(*)>20 from page),
      'items',coalesce((select jsonb_agg(lamthem.payment_details(a,actor) order by list.history_at desc,list.invitation_id desc)
        from (select * from page order by history_at desc,invitation_id desc limit 20) list
        join lamthem.payment_assignments a on a.invitation_id=list.invitation_id),'[]'::jsonb))
    into result from entries;
    result := jsonb_build_object('income',result);
  end if;
  return jsonb_build_object('owner',actor)||result;
end;
$$;

create function lamthem.payment_write(p_owner uuid,p_invitation uuid,p_action text,p_method text,
  p_reason text,p_note text,p_amount bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  assignment lamthem.payment_assignments%rowtype;
  payment lamthem.payments%rowtype;
  report lamthem.payment_reports%rowtype;
  note text := nullif(trim(p_note),'');
  occurred timestamptz;
  event_kind text;
  recipient uuid;
begin
  if p_action is null or p_action not in ('declare','receive','issue','share_qr','unshare_qr')
    or (p_action='declare' and (p_method is null or p_method not in ('cash','bank_transfer')))
    or (p_action<>'declare' and p_method is not null)
    or (p_action='issue' and (p_reason is null or p_reason not in ('not_received','amount_differs','disagreement','interrupted','other')
      or octet_length(coalesce(p_note,''))>2000 or char_length(note)>500
      or (p_amount is not null and (p_reason not in ('amount_differs','disagreement','interrupted') or p_amount not between 0 and 9007199254740991))))
    or (p_action<>'issue' and num_nonnulls(p_reason,p_note,p_amount)>0) then
    raise exception using errcode='22023',message='LAMTHEM_PAYMENT_INVALID';
  end if;

  -- Lock the existing assignment first. All payment and consent writes serialize on this row.
  perform 1 from lamthem.recruitment_assignments a join lamthem.invitations i on i.id=a.invitation_id
    join lamthem.jobs j on j.id=i.job_id
    where a.invitation_id=p_invitation
      and case p_action when 'issue' then actor in (j.requester_id,i.worker_id)
        when 'declare' then actor=j.requester_id else actor=i.worker_id end
    for no key update of a;
  if not found then raise exception using errcode='42501',message='LAMTHEM_PAYMENT_FORBIDDEN'; end if;
  select * into assignment from lamthem.payment_assignments where invitation_id=p_invitation;
  select * into payment from lamthem.payments where invitation_id=p_invitation;
  if not assignment.payable and not (p_action='issue' and assignment.interrupted) then
    raise exception using errcode='55000',message='LAMTHEM_PAYMENT_NOT_READY';
  end if;
  if p_reason='interrupted' and not assignment.interrupted then
    raise exception using errcode='22023',message='LAMTHEM_PAYMENT_INVALID';
  end if;

  occurred := clock_timestamp();
  recipient := case when actor=assignment.requester_id then assignment.worker_id else assignment.requester_id end;
  if p_action='unshare_qr' then
    delete from lamthem.payment_qr_shares where invitation_id=p_invitation;
  elsif p_action='declare' and payment.declared_at is not null then
    if payment.method is distinct from p_method then
      raise exception using errcode='55000',message='LAMTHEM_PAYMENT_ALREADY_DECLARED';
    end if;
  elsif p_action='receive' and payment.received_at is not null then
    null; -- Repeating the same receipt returns its original timestamp.
  elsif p_action='issue' and payment.received_at is null then
    select * into report from lamthem.payment_reports where invitation_id=p_invitation and reporter_id=actor;
    if found then
      if (report.reason,report.note,report.reported_received_vnd) is distinct from (p_reason,note,p_amount) then
        raise exception using errcode='55000',message='LAMTHEM_PAYMENT_ALREADY_REPORTED';
      end if;
    else
      if p_reason='amount_differs' and p_amount=assignment.planned_vnd then
        raise exception using errcode='22023',message='LAMTHEM_PAYMENT_INVALID';
      end if;
      insert into lamthem.payments(invitation_id,amount_vnd,issue_at)
        values(p_invitation,assignment.planned_vnd,occurred)
      on conflict(invitation_id) do update set issue_at=coalesce(lamthem.payments.issue_at,excluded.issue_at);
      insert into lamthem.payment_reports(invitation_id,reporter_id,reported_at,reason,note,reported_received_vnd)
        values(p_invitation,actor,occurred,p_reason,note,p_amount);
      event_kind := case when actor=assignment.requester_id then 'payment_reported_by_requester' else 'payment_reported' end;
    end if;
  elsif payment.received_at is not null or payment.issue_at is not null then
    raise exception using errcode='55000',message='LAMTHEM_PAYMENT_RESOLVED_OR_DISPUTED';
  elsif p_action='share_qr' then
    if not exists(select from storage.objects q where q.bucket_id='lamthem-bank-qr' and q.name=actor::text||'/qr.png') then
      raise exception using errcode='55000',message='LAMTHEM_PAYMENT_QR_MISSING';
    end if;
    insert into lamthem.payment_qr_shares(invitation_id) values(p_invitation) on conflict do nothing;
  elsif p_action='declare' then
    insert into lamthem.payments(invitation_id,amount_vnd,method,declared_by,declared_at)
      values(p_invitation,assignment.planned_vnd,p_method,actor,occurred);
    event_kind := 'payment_declared';
  elsif p_action='receive' then
    if payment.declared_at is null then
      raise exception using errcode='55000',message='LAMTHEM_PAYMENT_NOT_DECLARED';
    end if;
    update lamthem.payments set received_at=occurred,received_by=actor where invitation_id=p_invitation;
    event_kind := 'payment_received';
  end if;
  if event_kind is not null then
    insert into lamthem.invitation_events(recipient_id,invitation_id,kind,happened_at)
      values(recipient,p_invitation,event_kind,occurred);
  end if;
  return jsonb_build_object('owner',actor,'payment',lamthem.payment_details(assignment,actor));
end;
$$;

create function lamthem.payment_qr_access(p_owner uuid,p_invitation uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  worker uuid;
begin
  if p_invitation is null then
    select user_id into worker from lamthem.profiles where user_id=actor;
  else
    select a.worker_id into worker from lamthem.payment_assignments a
    join lamthem.payment_qr_shares s on s.invitation_id=a.invitation_id
    left join lamthem.payments p on p.invitation_id=a.invitation_id
    where a.invitation_id=p_invitation and a.requester_id=actor and a.payable
      and p.received_at is null and p.issue_at is null;
  end if;
  if worker is null then raise exception using errcode='42501',message='LAMTHEM_PAYMENT_FORBIDDEN'; end if;
  return jsonb_build_object('owner',actor,'path',worker::text||'/qr.png');
end;
$$;

create function public.lamthem_payment_read(p_owner uuid,p_invitation uuid default null,
  p_job uuid default null,p_before uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.payment_read(p_owner,p_invitation,p_job,p_before);
$$;
create function public.lamthem_payment_write(p_owner uuid,p_invitation uuid,p_action text,
  p_method text default null,p_reason text default null,p_note text default null,p_amount bigint default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select lamthem.payment_write(p_owner,p_invitation,p_action,p_method,p_reason,p_note,p_amount);
$$;
create function public.lamthem_payment_qr_access(p_owner uuid,p_invitation uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.payment_qr_access(p_owner,p_invitation);
$$;

revoke all on function lamthem.payment_details(lamthem.payment_assignments,uuid),
  lamthem.payment_read(uuid,uuid,uuid,uuid),lamthem.payment_write(uuid,uuid,text,text,text,text,bigint),
  lamthem.payment_qr_access(uuid,uuid),public.lamthem_payment_read(uuid,uuid,uuid,uuid),
  public.lamthem_payment_write(uuid,uuid,text,text,text,text,bigint),public.lamthem_payment_qr_access(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function lamthem.payment_read(uuid,uuid,uuid,uuid),lamthem.payment_write(uuid,uuid,text,text,text,text,bigint),
  lamthem.payment_qr_access(uuid,uuid),public.lamthem_payment_read(uuid,uuid,uuid,uuid),
  public.lamthem_payment_write(uuid,uuid,text,text,text,text,bigint),public.lamthem_payment_qr_access(uuid,uuid)
  to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
  values('lamthem-bank-qr','lamthem-bank-qr',false,524288,array['image/png']);

-- The dedicated Edge function checks participation and consent before every download.
-- Deny direct object access and URL signing, even under existing permissive policies for other buckets.
lock table only storage.objects,only lamthem.invitation_events in access exclusive mode nowait;
create policy lamthem_private_bank_qr on storage.objects as restrictive for all to anon,authenticated
  using (bucket_id is distinct from 'lamthem-bank-qr')
  with check (bucket_id is distinct from 'lamthem-bank-qr');

alter table lamthem.invitation_events drop constraint invitation_events_kind_check,
  add constraint invitation_events_kind_check check (kind in (
    'received','accepted','worker_accepted','worker_refused','unavailable','filled',
    'worker_departed','worker_arrived','worker_started','worker_reported','worker_cancelled',
    'work_confirmed','work_disputed','interruption_reported','interruption_agreed','interruption_disputed',
    'payment_declared','payment_received','payment_reported','payment_reported_by_requester'
  ));

commit;
