begin;

set local lock_timeout = '2s';

drop trigger lamthem_broadcast_recruitment_response on lamthem.invitation_events;
alter function lamthem.broadcast_recruitment_response() rename to broadcast_worker_refusal;

create or replace function lamthem.broadcast_worker_refusal()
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

create trigger lamthem_broadcast_worker_refusal after insert on lamthem.invitation_events
for each row when (new.kind='worker_refused') execute function lamthem.broadcast_worker_refusal();

commit;
