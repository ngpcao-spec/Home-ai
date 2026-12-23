begin;

-- Keep the notification list grouped by conversation and count actual incoming messages for the tab.
create or replace function lamthem.chat_unread(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
begin
  return (
    select jsonb_build_object(
      'owner',actor,
      'unread_count',coalesce(sum(pending.total),0),
      'threads',coalesce(jsonb_agg(jsonb_build_object(
        'kind','chat_received','conversation',t.invitation_id,
        'activity',r.terms->>'activity','at',latest.created_at
      ) order by latest.created_at desc,t.invitation_id),'[]'::jsonb)
    )
    from lamthem.chat_threads t
    join lamthem.invitations i on i.id=t.invitation_id and i.state='accepted'
    join lamthem.invitation_recruitments r on r.job_id=i.job_id
    left join lamthem.chat_reads seen on seen.invitation_id=t.invitation_id and seen.user_id=actor
    cross join lateral (
      select count(*) as total,max(m.id) as latest_id
      from lamthem.chat_messages m
      where m.invitation_id=t.invitation_id and m.sender_id<>actor and m.id>coalesce(seen.last_read_id,0)
    ) pending
    join lamthem.chat_messages latest on latest.id=pending.latest_id
    where t.requester_id=actor or t.worker_id=actor
  );
end;
$$;

commit;
