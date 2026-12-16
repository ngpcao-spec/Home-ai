begin;

set local lock_timeout = '250ms';

create table lamthem.mission_reminders (
  invitation_id uuid not null references lamthem.recruitment_assignments(invitation_id),
  kind text not null check (kind in ('mission_24h','presence_2h','presence_1h','presence_30m')),
  recipient_id uuid not null,
  first_start timestamptz not null,
  due_at timestamptz not null,
  relevant_until timestamptz not null,
  processed_at timestamptz,
  published_at timestamptz,
  primary key (invitation_id, kind),
  check (due_at < relevant_until and relevant_until <= first_start),
  check (published_at is null or (processed_at is not null and published_at = processed_at))
);

alter table lamthem.mission_reminders enable row level security;
alter table lamthem.mission_reminders force row level security;
revoke all on lamthem.mission_reminders from public, anon, authenticated, service_role;
create index lamthem_reminders_due_idx on lamthem.mission_reminders (due_at, invitation_id, kind) where processed_at is null;
create index lamthem_reminders_inbox_idx on lamthem.mission_reminders (recipient_id, published_at desc) where published_at is not null;

lock table only lamthem.recruitment_assignments in access exclusive mode nowait;
alter table lamthem.recruitment_assignments add column reconfirmed_at timestamptz
  check (reconfirmed_at is null or reconfirmed_at >= confirmed_at);

create function lamthem.mission_reminder_windows(p_first timestamptz)
returns table (kind text, due_at timestamptz, relevant_until timestamptz)
language sql immutable set search_path = '' as $$
  values ('mission_24h',p_first - interval '24 hours',p_first - interval '2 hours'),
    ('presence_2h',p_first - interval '2 hours',p_first - interval '1 hour'),
    ('presence_1h',p_first - interval '1 hour',p_first - interval '30 minutes'),
    ('presence_30m',p_first - interval '30 minutes',p_first);
$$;

-- The Phase 7 acceptance inserts the assignment and all reservations in the same transaction.
create function lamthem.stage_mission_reminders()
returns trigger language plpgsql set search_path = '' as $$
begin
  insert into lamthem.mission_reminders(invitation_id,kind,recipient_id,first_start,due_at,relevant_until)
    select new.invitation_id,w.kind,case when w.kind='presence_30m' then j.requester_id else i.worker_id end,
      (r.terms->>'first_start')::timestamptz,w.due_at,w.relevant_until
    from lamthem.invitations i join lamthem.jobs j on j.id=i.job_id
    join lamthem.invitation_recruitments r on r.job_id=i.job_id
    cross join lateral lamthem.mission_reminder_windows((r.terms->>'first_start')::timestamptz) w
    where i.id=new.invitation_id and w.due_at >= new.confirmed_at;
  return new;
end;
$$;

create trigger lamthem_stage_mission_reminders after insert on lamthem.recruitment_assignments
for each row execute function lamthem.stage_mission_reminders();

-- Existing assignments keep only milestones that are still ahead at migration time.
insert into lamthem.mission_reminders(invitation_id,kind,recipient_id,first_start,due_at,relevant_until)
  select a.invitation_id,w.kind,case when w.kind='presence_30m' then j.requester_id else i.worker_id end,
    (r.terms->>'first_start')::timestamptz,w.due_at,w.relevant_until
  from lamthem.recruitment_assignments a
  join lamthem.invitations i on i.id=a.invitation_id and i.state='accepted'
  join lamthem.jobs j on j.id=i.job_id and j.state='confirmed'
  join lamthem.invitation_recruitments r on r.job_id=i.job_id
  cross join lateral lamthem.mission_reminder_windows((r.terms->>'first_start')::timestamptz) w
  where w.due_at >= greatest(a.confirmed_at,statement_timestamp());

create function lamthem.has_first_reservation(p_job uuid,p_worker uuid,p_start timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select exists(select from lamthem.match_bookings
    where job_id=p_job and worker_id=p_worker and starts_at=p_start);
$$;

-- The worker reconfirmation and the dispatcher serialize on the same assignment row.
-- Internal publication is the update itself, so a failed transaction leaves the reminder pending.
create function lamthem.process_mission_reminders(p_now timestamptz default clock_timestamp(),p_limit integer default 200)
returns jsonb language plpgsql set search_path = '' as $$
declare
  result jsonb;
  locked_ids uuid[];
begin
  if p_now is null or p_limit is null or p_limit not between 1 and 500 then
    raise exception 'LAMTHEM_INVALID_REMINDER_BATCH' using errcode='22023';
  end if;
  with due as materialized (
    select invitation_id,due_at from lamthem.mission_reminders
    where processed_at is null and due_at <= p_now
    order by due_at,invitation_id,kind limit p_limit * 4
  ), queued as (
    select invitation_id,min(due_at) as due_at from due group by invitation_id
  ), locked as materialized (
    select a.invitation_id
    from queued q join lamthem.recruitment_assignments a using(invitation_id)
    order by q.due_at,a.invitation_id limit p_limit
    for no key update of a skip locked
  )
  select coalesce(array_agg(invitation_id),'{}'::uuid[]) into locked_ids from locked;

  -- Take a fresh statement snapshot after acquiring the locks.
  with processed as (
    update lamthem.mission_reminders m set processed_at=p_now,
      published_at=case when p_now < m.relevant_until and m.due_at >= a.confirmed_at
        and (m.kind='mission_24h' or a.reconfirmed_at is null)
        and i.state='accepted' and j.state='confirmed'
        and (r.terms->>'first_start')::timestamptz=m.first_start
        and lamthem.has_first_reservation(j.id,i.worker_id,m.first_start) then p_now end
    from lamthem.recruitment_assignments a join lamthem.invitations i on i.id=a.invitation_id
    join lamthem.jobs j on j.id=i.job_id
    join lamthem.invitation_recruitments r on r.job_id=j.id
    where a.invitation_id=any(locked_ids) and m.invitation_id=a.invitation_id
      and m.processed_at is null and m.due_at <= p_now
    returning m.published_at
  )
  select jsonb_build_object('assignments',cardinality(locked_ids),
    'created',count(published_at),'skipped',count(*)-count(published_at))
  into result from processed;
  return result;
end;
$$;

create function lamthem.presence_status(p_reconfirmed timestamptz,p_first timestamptz,p_active boolean,p_now timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('state',case
      when p_reconfirmed is not null then 'reconfirmed'
      when not p_active or p_first <= p_now then 'closed'
      when p_first - interval '2 hours' <= p_now then 'waiting'
      else 'confirmed' end,
    'opens_at',p_first - interval '2 hours','reconfirmed_at',p_reconfirmed);
$$;

create function lamthem.reconfirm_presence(p_owner uuid,p_invitation uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  previous timestamptz;
  first_start timestamptz;
  now_at timestamptz;
begin
  perform 1 from lamthem.recruitment_assignments a join lamthem.invitations i on i.id=a.invitation_id
    where a.invitation_id=p_invitation and i.worker_id=actor for no key update of a;
  if not found then raise exception 'LAMTHEM_PRESENCE_DENIED' using errcode='42501'; end if;

  select a.reconfirmed_at,(r.terms->>'first_start')::timestamptz into previous,first_start
  from lamthem.recruitment_assignments a
  join lamthem.invitations i on i.id=a.invitation_id
  join lamthem.jobs j on j.id=i.job_id
  join lamthem.invitation_recruitments r on r.job_id=j.id
  where a.invitation_id=p_invitation and i.worker_id=actor and i.state='accepted' and j.state='confirmed'
    and lamthem.has_first_reservation(j.id,actor,(r.terms->>'first_start')::timestamptz);
  if not found then raise exception 'LAMTHEM_PRESENCE_DENIED' using errcode='42501'; end if;
  now_at := clock_timestamp();
  if previous is not null then
    return jsonb_build_object('owner',actor,'status','reconfirmed','reconfirmed_at',previous);
  end if;
  if now_at < first_start - interval '2 hours' or now_at >= first_start then
    return jsonb_build_object('owner',actor,'status',case when now_at < first_start then 'too_early' else 'closed' end);
  end if;
  update lamthem.recruitment_assignments set reconfirmed_at=now_at where invitation_id=p_invitation;
  return jsonb_build_object('owner',actor,'status','reconfirmed','reconfirmed_at',now_at);
end;
$$;

create function lamthem.reminder_invitation_detail(p_owner uuid,p_invitation uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
  presence jsonb;
begin
  if p_invitation is null then raise exception 'LAMTHEM_INVITATION_DENIED' using errcode='42501'; end if;
  result := lamthem.invitation_inbox(p_owner,false,null,p_invitation);
  select lamthem.presence_status(a.reconfirmed_at,(r.terms->>'first_start')::timestamptz,
    j.state='confirmed' and lamthem.has_first_reservation(j.id,i.worker_id,(r.terms->>'first_start')::timestamptz),
    statement_timestamp()) into presence
  from lamthem.recruitment_assignments a join lamthem.invitations i on i.id=a.invitation_id
  join lamthem.jobs j on j.id=i.job_id join lamthem.invitation_recruitments r on r.job_id=j.id
  where i.id=p_invitation and i.worker_id=p_owner and i.state='accepted';
  return case when presence is null then result else jsonb_set(result,'{invitation,presence}',presence) end;
end;
$$;

create function lamthem.reminder_recruitment_progress(p_owner uuid,p_job_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb := lamthem.invitation_progress(p_owner,p_job_id);
begin
  return jsonb_set(result,'{invitations}',coalesce((
    select jsonb_agg(
      case when a.invitation_id is null then c.item else c.item || jsonb_build_object('presence',
        lamthem.presence_status(a.reconfirmed_at,(r.terms->>'first_start')::timestamptz,
          lamthem.has_first_reservation(p_job_id,i.worker_id,(r.terms->>'first_start')::timestamptz),statement_timestamp())
        || jsonb_build_object('alerted',a.reconfirmed_at is null and m.published_at is not null))
      end order by c.position)
    from jsonb_array_elements(result->'invitations') with ordinality c(item,position)
    join lamthem.invitations i on i.id=(c.item->>'id')::uuid and i.job_id=p_job_id
    left join lamthem.recruitment_assignments a on a.invitation_id=i.id and i.state='accepted'
    left join lamthem.invitation_recruitments r on r.job_id=i.job_id
    left join lamthem.mission_reminders m on m.invitation_id=a.invitation_id and m.kind='presence_30m'
  ),'[]'::jsonb));
end;
$$;

create function lamthem.upcoming_reminder_mission(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  now_at timestamptz := statement_timestamp();
begin
  return jsonb_build_object('owner',actor,'upcoming',(
    select lamthem.invitation_item(i,r.terms,p.display_name,true,now_at) || jsonb_build_object(
      'next_slot',jsonb_build_object('start',b.starts_at,'end',b.ends_at),
      'presence',lamthem.presence_status(a.reconfirmed_at,(r.terms->>'first_start')::timestamptz,
        lamthem.has_first_reservation(j.id,actor,(r.terms->>'first_start')::timestamptz),now_at))
    from lamthem.match_bookings b join lamthem.invitations i on i.job_id=b.job_id and i.worker_id=actor and i.state='accepted'
    join lamthem.recruitment_assignments a on a.invitation_id=i.id
    join lamthem.invitation_recruitments r on r.job_id=i.job_id
    join lamthem.jobs j on j.id=i.job_id and j.state='confirmed'
    join lamthem.profiles p on p.user_id=j.requester_id
    where b.worker_id=actor and b.starts_at>=now_at
    order by b.starts_at,b.job_id limit 1
  ));
end;
$$;

create function lamthem.notification_center(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  prior jsonb := lamthem.invitation_notifications(p_owner);
begin
  return jsonb_build_object('owner',p_owner,'notifications',coalesce((
    select jsonb_agg(n.item order by n.happened_at desc,n.tie)
    from (
      select all_events.* from (
        select item,(item->>'at')::timestamptz as happened_at,'invitation:'||position as tie
        from jsonb_array_elements(prior->'notifications') with ordinality i(item,position)
        union all
        select jsonb_build_object('kind',m.kind,'activity',r.terms->>'activity','at',m.published_at,
          'invitation',case when m.kind<>'presence_30m' then i.id end,
          'job',case when m.kind='presence_30m' then j.id end,
          'first_start',m.first_start,
          'address',case when m.kind<>'presence_30m' then r.terms->>'address' end,
          'individual_vnd',case when m.kind<>'presence_30m' then r.terms->'individual_vnd' end,
          'reconfirmed_at',a.reconfirmed_at),
          m.published_at,'reminder:'||m.invitation_id||':'||m.kind
        from lamthem.mission_reminders m
        join lamthem.recruitment_assignments a on a.invitation_id=m.invitation_id
        join lamthem.invitations i on i.id=m.invitation_id and i.state='accepted'
        join lamthem.jobs j on j.id=i.job_id
        join lamthem.invitation_recruitments r on r.job_id=j.id
        where m.recipient_id=p_owner and m.published_at is not null
          and ((m.kind='presence_30m' and j.requester_id=p_owner)
            or (m.kind<>'presence_30m' and i.worker_id=p_owner))
      ) all_events order by happened_at desc,tie limit 50
    ) n
  ),'[]'::jsonb));
end;
$$;

create function public.lamthem_reconfirm_presence(p_owner uuid,p_invitation uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select lamthem.reconfirm_presence(p_owner,p_invitation);
$$;

create function public.lamthem_reminder_invitation_detail(p_owner uuid,p_invitation uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.reminder_invitation_detail(p_owner,p_invitation);
$$;

create function public.lamthem_reminder_recruitment_progress(p_owner uuid,p_job_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.reminder_recruitment_progress(p_owner,p_job_id);
$$;

create function public.lamthem_upcoming_reminder_mission(p_owner uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.upcoming_reminder_mission(p_owner);
$$;

create function public.lamthem_notification_center(p_owner uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.notification_center(p_owner);
$$;

revoke all on function lamthem.mission_reminder_windows(timestamptz),lamthem.stage_mission_reminders(),
  lamthem.has_first_reservation(uuid,uuid,timestamptz),lamthem.process_mission_reminders(timestamptz,integer),
  lamthem.presence_status(timestamptz,timestamptz,boolean,timestamptz),lamthem.reconfirm_presence(uuid,uuid),
  lamthem.reminder_invitation_detail(uuid,uuid),lamthem.reminder_recruitment_progress(uuid,uuid),
  lamthem.upcoming_reminder_mission(uuid),lamthem.notification_center(uuid),
  public.lamthem_reconfirm_presence(uuid,uuid),public.lamthem_reminder_invitation_detail(uuid,uuid),
  public.lamthem_reminder_recruitment_progress(uuid,uuid),public.lamthem_upcoming_reminder_mission(uuid),
  public.lamthem_notification_center(uuid) from public, anon, authenticated, service_role;

grant execute on function lamthem.reconfirm_presence(uuid,uuid),
  lamthem.reminder_invitation_detail(uuid,uuid),lamthem.reminder_recruitment_progress(uuid,uuid),
  lamthem.upcoming_reminder_mission(uuid),lamthem.notification_center(uuid),
  public.lamthem_reconfirm_presence(uuid,uuid),public.lamthem_reminder_invitation_detail(uuid,uuid),
  public.lamthem_reminder_recruitment_progress(uuid,uuid),public.lamthem_upcoming_reminder_mission(uuid),
  public.lamthem_notification_center(uuid) to authenticated;

commit;
