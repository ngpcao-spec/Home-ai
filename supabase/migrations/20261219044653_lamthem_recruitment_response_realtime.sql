begin;

set local lock_timeout = '2s';

drop trigger lamthem_broadcast_worker_refusal on lamthem.invitation_events;
alter function lamthem.broadcast_worker_refusal() rename to broadcast_recruitment_response;

create or replace function lamthem.broadcast_recruitment_response()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  job uuid;
begin
  select i.job_id into job
  from lamthem.invitations i join lamthem.jobs j on j.id=i.job_id
  where i.id=new.invitation_id and j.requester_id=new.recipient_id
    and i.state=case new.kind when 'worker_accepted' then 'accepted' when 'worker_refused' then 'refused' end;
  if job is not null then
    perform realtime.send(jsonb_build_object('id',new.invitation_id,'job',job),
      new.kind,'lamthem-offer-user:'||new.recipient_id,true);
  end if;
  return null;
exception when others then
  raise log 'LAMTHEM_RECRUITMENT_RESPONSE_BROADCAST %',sqlstate;
  return null;
end;
$$;

create trigger lamthem_broadcast_recruitment_response after insert on lamthem.invitation_events
for each row when (new.kind in ('worker_accepted','worker_refused')) execute function lamthem.broadcast_recruitment_response();

commit;