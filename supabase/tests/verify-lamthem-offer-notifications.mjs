import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { paymentMission } from './fixtures/lamthem-payment-mission.mjs';
import { contact, rpc, users } from './verify-lamthem-phase14.mjs';

export const isolateDeliveryTransport = String.raw`
  create schema if not exists extensions;
  create extension if not exists pgcrypto with schema extensions;
  create schema vault;
  create table vault.decrypted_secrets(name text, decrypted_secret text);
  insert into vault.decrypted_secrets values
    ('lamthem_push_dispatch_key',repeat('a',64)),
    ('lamthem_push_project_url','https://abcdefghijklmnopqrst.supabase.co');
  create schema net;
  create table net.fixture_requests(id bigint generated always as identity, created_at timestamptz default clock_timestamp());
  create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer)
  returns bigint language plpgsql as $fixture$
  declare request_id bigint;
  begin
    if current_setting('fixture.fail_push',true)='on' then
      raise exception 'Fixture transport unavailable';
    end if;
    if url<>'https://abcdefghijklmnopqrst.supabase.co/functions/v1/lamthem-web-push' then
      raise exception 'Unexpected dispatch target';
    end if;
    insert into net.fixture_requests default values returning id into request_id;
    return request_id;
  end;
  $fixture$;
`;

export async function verifyOfferNotifications({ db, open }) {
  const { worker, requester, other } = users;
  const workerTopic = 'lamthem-offer-user:' + worker.id;
  const key = (await db.query('select public_key from lamthem.push_settings')).rows[0].public_key;
  const binding = randomUUID();
  const args = [binding,randomUUID(),randomUUID(),key,
    'https://fcm.googleapis.com/fcm/send/offer-fixture',key,Buffer.alloc(16,1).toString('base64url'),null,'Android'];
  await rpc(db,worker,'lamthem_push_enroll',args);
  await db.query("update lamthem.push_devices set enrolled_at=clock_timestamp()-interval '1 day' where binding=$1",[binding]);
  const concurrent = await open();
  const count = async (connection, table) => (await connection.query('select count(*)::int as n from ' + table)).rows[0].n;
  async function job(openInvitation = true) {
    const { ids: [id] } = await paymentMission(db,{requester:requester.id,workers:[worker.id],daysAgo:-4,lifecycle:'active'});
    if (openInvitation) await db.query("update lamthem.invitations set state='open',decided_at=null where id=$1",[id]);
    return id;
  }
  const push = (id,kind='received') => db.query("insert into lamthem.invitation_events(recipient_id,invitation_id,kind,happened_at) values($1,$2,$3,clock_timestamp()) on conflict do nothing",[worker.id,id,kind]);
  const claim = connection => rpc(connection,null,'lamthem_push_claim',[key,50],{role:'service_role'});
  const finish = batch => rpc(db,null,'lamthem_push_finish',[JSON.stringify(batch.map(item => ({
    id:item.id,lease:item.lease,outcome:'accepted',code:'http_201',ms:4,
    sent_at:new Date().toISOString(),replied_at:new Date().toISOString(),
  })))],{role:'service_role'});

  const first = await job();
  const second = await job();
  const ordinary = await job(false);
  const wakes = await count(db,'net.fixture_requests');
  await db.query('begin');
  await push(ordinary,'accepted');
  await push(first);
  await push(first);
  await push(second);
  assert.equal(await count(db,'net.fixture_requests'),wakes+1);
  assert.equal(await count(concurrent,'net.fixture_requests'),wakes);
  assert.equal((await claim(concurrent)).length,0);
  await db.query('commit');
  assert.equal(await count(concurrent,'net.fixture_requests'),wakes+1);
  const queue = (await db.query("select d.occurred_at<=e.recorded_at and e.recorded_at<=d.queued_at as ordered from lamthem.push_deliveries d join lamthem.invitation_events e on e.id=d.source_id where d.invitation_id=$1 and d.kind='received'",[first])).rows;
  assert.deepEqual(queue,[{ordered:true}]);
  const firstClaim = await rpc(db,null,'lamthem_push_claim',[key,1],{role:'service_role'});
  assert.deepEqual(firstClaim.map(item=>item.kind),['received']);
  const [batch, raced] = await Promise.all([claim(db),claim(concurrent)]);
  const sends = [...firstClaim,...batch,...raced];
  assert.deepEqual(sends.map(item=>item.kind).sort(),['accepted','received','received']);
  assert.equal(new Set(sends.map(item=>item.id)).size,3);
  assert.equal(await finish(sends),3);
  assert.equal(await finish(sends),0);
  assert.equal((await db.query("select count(*)::int as n from lamthem.push_deliveries where invitation_id=any($1::uuid[]) and provider_replied_at>=provider_sent_at",[[first,second,ordinary]])).rows[0].n,3);
  console.log('OK Déclenchement transactionnel unique, priorité, concurrence et horodatages');

  const abandoned = await job();
  const beforeRollback = await count(db,'net.fixture_requests');
  await db.query('begin');
  await push(abandoned);
  await db.query('rollback');
  assert.equal(await count(db,'net.fixture_requests'),beforeRollback);
  assert.equal((await claim(db)).length,0);

  const backstop = await job();
  await db.query("set fixture.fail_push='on'");
  await push(backstop);
  assert.equal(await count(db,'net.fixture_requests'),beforeRollback);
  await db.query("set fixture.fail_push='off'");
  assert.ok((await db.query('select lamthem.push_wake() as id')).rows[0].id);
  assert.equal(await count(db,'net.fixture_requests'),beforeRollback+1);
  const recovered = await claim(concurrent);
  assert.equal(recovered.length,1);
  assert.equal(recovered[0].invitation,backstop);
  await finish(recovered);
  assert.equal((await claim(db)).length,0);
  console.log('OK Annulation de transaction et reprise durable par la fonction du Cron');

  const closed = await job();
  await push(closed);
  await db.query("update lamthem.invitations set state='closed',decided_at=clock_timestamp() where id=$1",[closed]);
  assert.equal((await claim(db)).length,0);
  assert.equal((await db.query("select status from lamthem.push_deliveries where invitation_id=$1 and kind='received'",[closed])).rows[0].status,'obsolete');

  await db.query("select set_config('realtime.topic',$1,false)",[workerTopic]);
  const select = "select event,payload,private from realtime.messages where topic=$1 and payload->>'id'=$2";
  const seen = await contact(db,worker,select,[workerTopic,closed]);
  assert.deepEqual(seen.map(row=>row.event).sort(),['closed','offer']);
  for (const row of seen) {
    assert.equal(row.private,true);
    assert.deepEqual(Object.keys(row.payload).sort(),['at','id']);
  }
  for (const actor of [other,requester,users.home,null,{...worker,anonymous:true}]) {
    assert.equal((await contact(db,actor,select,[workerTopic,closed])).length,0);
  }
  await assert.rejects(()=>contact(db,worker,"insert into realtime.messages(topic,extension) values($1,'broadcast')",[workerTopic]),{code:'42501'});
  const homeTopic = 'home-ai-fixture';
  await db.query("select set_config('realtime.topic',$1,false)",[homeTopic]);
  await contact(db,users.home,"insert into realtime.messages(topic,extension) values($1,'broadcast')",[homeTopic]);
  assert.equal((await contact(db,users.home,'select topic from realtime.messages where topic=$1',[homeTopic])).length,1);
  console.log('OK Offre devenue indisponible, confidentialité Realtime et isolation HOME AI');
}

export async function verifyWorkerRefusal({ db, open }) {
  const { requester, worker, other } = users;
  const key = (await db.query('select public_key from lamthem.push_settings')).rows[0].public_key;
  const { job, ids: [invitation] } = await paymentMission(db,{
    requester:requester.id,workers:[worker.id],daysAgo:-4,lifecycle:'active',
  });
  await db.query('delete from lamthem.match_bookings where job_id=$1',[job]);
  await db.query("update lamthem.invitations set state='open',decided_at=null where id=$1",[invitation]);
  await db.query('insert into lamthem.review_recipe_jobs(job_id) values($1)',[job]);
  await db.query('insert into lamthem.push_pilot_trials(job_id) values($1)',[job]);

  const decline = () => rpc(db,worker,'lamthem_respond_invitation',[worker.id,invitation,false]);
  assert.equal((await decline()).status,'refused');
  assert.equal((await decline()).status,'refused');
  const { rows: receivers } = await db.query(
    "select d.owner from lamthem.push_deliveries y join lamthem.push_devices d on d.binding=y.binding where y.invitation_id=$1 and y.kind='worker_refused'",
    [invitation]);
  assert.deepEqual(receivers,[{owner:requester.id}]);

  const inbox = await rpc(db,requester,'lamthem_notification_center',[requester.id]);
  assert.equal(inbox.notifications.filter(item => item.kind==='worker_refused' && item.job===job).length,1);

  const topic = 'lamthem-offer-user:' + requester.id;
  await db.query("select set_config('realtime.topic',$1,false)",[topic]);
  const broadcast = "select payload,private from realtime.messages where topic=$1 and event='worker_refused' and payload->>'id'=$2";
  assert.deepEqual(await contact(db,requester,broadcast,[topic,invitation]),[{payload:{id:invitation,job},private:true}]);
  assert.deepEqual(await contact(db,worker,broadcast,[topic,invitation]),[]);
  assert.deepEqual(await contact(db,other,broadcast,[topic,invitation]),[]);

  const claim = connection => rpc(connection,null,'lamthem_push_claim',[key,50],{role:'service_role'});
  const firstReceiver = await open();
  const [first,second] = await Promise.all([claim(db),claim(firstReceiver)]);
  const found = [...first,...second].filter(item => item.invitation===invitation);
  assert.equal(found.length,1);
  assert.equal(found[0].kind,'worker_refused');
  assert.deepEqual(await rpc(db,requester,'lamthem_push_open',[found[0].id]),{kind:'recruitment',id:job});
  assert.equal(await rpc(db,worker,'lamthem_push_open',[found[0].id]),null);
  console.log('OK Refus idempotent, Realtime privé, Push unique et ouverture de la demande');
}

export async function verifyRequesterAcceptance({ db }) {
  const { requester, worker, other } = users;
  const acceptedJob = await paymentMission(db,{
    requester:requester.id,workers:[worker.id],daysAgo:-4,lifecycle:'active',
  });
  const [invitation] = acceptedJob.ids;
  const event = recipient => db.query(
    "insert into lamthem.invitation_events(recipient_id,invitation_id,kind,happened_at) values($1,$2,'worker_accepted',clock_timestamp()) on conflict do nothing",
    [recipient,invitation]);
  await event(requester.id);
  await event(requester.id);

  const topic = 'lamthem-offer-user:' + requester.id;
  await db.query("select set_config('realtime.topic',$1,false)",[topic]);
  const broadcast = "select payload,private from realtime.messages where topic=$1 and event='worker_accepted' and payload->>'id'=$2";
  assert.deepEqual(await contact(db,requester,broadcast,[topic,invitation]),
    [{payload:{id:invitation,job:acceptedJob.job},private:true}]);
  assert.deepEqual(await contact(db,worker,broadcast,[topic,invitation]),[]);
  assert.deepEqual(await contact(db,other,broadcast,[topic,invitation]),[]);
  const inbox = await rpc(db,requester,'lamthem_notification_center',[requester.id]);
  assert.equal(inbox.notifications.filter(item => item.kind==='worker_accepted' && item.job===acceptedJob.job).length,1);
  console.log('OK Acceptation diffusée une seule fois et visible dans les notifications du demandeur');
}
