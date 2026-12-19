begin;

set local lock_timeout = '2s';

create or replace function lamthem.push_job_allowed(p_job uuid,p_kind text,p_requester uuid,p_worker uuid)
returns boolean language sql stable set search_path = '' as $$
  select (
    not exists(select from lamthem.payment_recipe_jobs where job_id=p_job)
    and not exists(select from lamthem.review_recipe_jobs where job_id=p_job)
  ) or (
    p_kind in ('received','accepted','worker_accepted','worker_refused','filled','message')
    and p_requester<>p_worker
    and exists (select from lamthem.push_pilot_trials where job_id=p_job)
    and (select count(*) from lamthem.push_pilot_accounts where user_id in (p_requester,p_worker))=2
  );
$$;

create or replace function lamthem.push_from_event()
returns trigger language plpgsql set search_path = '' as $$
declare
  expiry timestamptz;
  rec uuid;
  review record;
begin
  if not exists(select from lamthem.push_settings where singleton and enabled) then return null; end if;
  if tg_table_name='invitation_events' then
    if new.kind not in ('received','accepted','worker_accepted','worker_refused','unavailable','filled','worker_cancelled',
      'worker_departed','worker_arrived','worker_reported','payment_declared','payment_received',
      'payment_reported','payment_reported_by_requester','work_disputed','interruption_reported','interruption_disputed') then
      return null;
    end if;
    expiry := new.happened_at + case when new.kind in ('worker_departed','worker_arrived') then interval '30 minutes'
      when new.kind='received' then interval '6 hours' else interval '24 hours' end;
    if new.kind='received' then
      expiry := least(expiry,(select expires_at from lamthem.invitations where id=new.invitation_id));
    end if;
    perform lamthem.push_enqueue(new.recipient_id,new.invitation_id,new.kind,new.id,new.happened_at,expiry,new.happened_at);
  elsif tg_table_name='mission_reminders' then
    perform lamthem.push_enqueue(new.recipient_id,new.invitation_id,new.kind,0,new.published_at,new.relevant_until,new.published_at);
  elsif tg_table_name='chat_messages' then
    select case new.sender_id when t.requester_id then t.worker_id when t.worker_id then t.requester_id end into rec
    from lamthem.chat_threads t where t.invitation_id=new.invitation_id;
    -- At most one system notification per conversation, recipient and 30-second window.
    perform lamthem.push_enqueue(rec,new.invitation_id,'message',floor(extract(epoch from new.created_at)/30)::bigint,
      new.created_at,new.created_at+interval '24 hours',new.created_at,new.id);
  else
    select * into review from lamthem.review_assignments where invitation_id=new.invitation_id and not is_recipe;
    if tg_table_name='recruitment_assignments' and review.opened_at is not null then
      perform lamthem.push_enqueue(person,new.invitation_id,'review_open',0,review.opened_at,review.deadline,review.opened_at)
        from unnest(array[review.worker_id,review.requester_id]) person;
    elsif tg_table_name='reviews' and review.opened_at is not null then
      -- A second review can publish the first one early. The existing trigger
      -- and view decide the time. Send only to the author being evaluated.
      select case new.author_id when review.requester_id then review.worker_id else review.requester_id end into rec;
      perform lamthem.push_enqueue(rec,new.invitation_id,'review_published',0,new.submitted_at,
        new.publish_at+interval '24 hours',new.publish_at);
    end if;
  end if;
  return null;
exception when others then
  -- Keep the source transaction available. Log a code only, never endpoints,
  -- message content, identifiers or secrets.
  raise log 'LAMTHEM_PUSH_ENQUEUE % %',tg_table_name,sqlstate;
  return null;
end;
$$;

create function lamthem.broadcast_worker_refusal()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  job uuid;
begin
  select i.job_id into job
  from lamthem.invitations i join lamthem.jobs j on j.id=i.job_id
  where i.id=new.invitation_id and i.state='refused' and j.requester_id=new.recipient_id;
  if job is not null then
    perform realtime.send(jsonb_build_object('id',new.invitation_id,'job',job),
      'worker_refused','lamthem-offer-user:'||new.recipient_id,true);
  end if;
  return null;
exception when others then
  raise log 'LAMTHEM_REFUSAL_BROADCAST %',sqlstate;
  return null;
end;
$$;

revoke all on function lamthem.broadcast_worker_refusal() from public,anon,authenticated,service_role;

create trigger lamthem_broadcast_worker_refusal after insert on lamthem.invitation_events
for each row when (new.kind='worker_refused') execute function lamthem.broadcast_worker_refusal();

commit;
