import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { paymentMission } from './fixtures/lamthem-payment-mission.mjs';
import { contact, rpc, seedAdmin, users } from './verify-lamthem-phase14.mjs';

const key = Buffer.concat([Buffer.from([4]),Buffer.alloc(64,1)]).toString('base64url');
const auth = Buffer.alloc(16,1).toString('base64url');
const makeDevice = () => ({
  binding:randomUUID(), installation:randomUUID(), revoker:randomUUID(),
  endpoint:'https://fcm.googleapis.com/fcm/send/fixture-'+randomUUID(),
});
const enroll = (db,user,d) => rpc(db,user,'lamthem_push_enroll',
  [d.binding,d.installation,d.revoker,key,d.endpoint,key,auth,null,'Android']);
const devices = (db,user,remove=null) => rpc(db,user,'lamthem_push_devices',[remove]);
const claim = db => rpc(db,null,'lamthem_push_claim',[key,50],{role:'service_role'});
const receipts = (rows,outcome) => JSON.stringify(rows.map(row=>({
  id:row.id,lease:row.lease,outcome,code:outcome,ms:1,delay:30,
})));
const finish = (db,rows,outcome='accepted') => rpc(db,null,'lamthem_push_finish',[receipts(rows,outcome)],{role:'service_role'});
const openPush = (db,user,id) => rpc(db,user,'lamthem_push_open',[id]);
const event = (db,recipient,id,kind) => db.query(
  'insert into lamthem.invitation_events(recipient_id,invitation_id,kind,happened_at) values($1,$2,$3,clock_timestamp()) on conflict do nothing',
  [recipient,id,kind]);
const messages = (db,id,sender,count) => db.query(
  "insert into lamthem.chat_messages(invitation_id,sender_id,client_key,body) select $1,$2,gen_random_uuid(),'Message fictif' from generate_series(1,$3::int)",
  [id,sender,count]);

export async function verifyWebPush({db,open}) {
  await seedAdmin(db);
  const secondConnection = await open();
  const {requester,worker,other} = users;
  const first=makeDevice(), second=makeDevice(), third=makeDevice();
  const groups=[];
  const check=async(name,run)=>{await run(); groups.push(name); console.log('OK '+name);};
  const job=options=>paymentMission(db,{requester:requester.id,workers:[worker.id],...options});
  const future=async daysAgo=>{
    const mission=await job({daysAgo,lifecycle:'active'});
    await db.query('update lamthem.recruitment_assignments set arrived_at=null,work_started_at=null where invitation_id=$1',mission.ids);
    return mission;
  };
  await check('Inscription, autorisations, destinations et appareils multiples',async()=>{
    assert.deepEqual(await devices(db,worker),{key:null,devices:[]});
    await assert.rejects(()=>enroll(db,worker,first),{code:'22023'});
    await assert.rejects(()=>devices(db,null),{code:'42501'});
    await assert.rejects(()=>devices(db,{id:worker.id,session:randomUUID()}),{code:'42501'});
    await db.query('update lamthem.push_settings set enabled=true,public_key=$1',[key]);
    assert.deepEqual(await devices(db,worker),{key:null,devices:[]});
    await assert.rejects(()=>enroll(db,worker,first),{code:'42501'});
    await db.query('insert into lamthem.push_pilot_accounts values($1,1),($2,2)',[worker.id,requester.id]);
    await assert.rejects(()=>enroll(db,worker,{...first,endpoint:'https://127.0.0.1/push-fixture'}),{code:'22023'});
    assert.equal(await enroll(db,worker,first),first.binding);
    assert.equal(await enroll(db,worker,first),first.binding);
    await enroll(db,worker,second);
    await enroll(db,requester,third);
    assert.equal((await devices(db,worker)).devices.length,2);
    assert.equal((await devices(db,other,first.binding)).devices.length,0);
    assert.equal((await devices(db,worker)).devices.length,2);
    await assert.rejects(()=>enroll(db,other,makeDevice()),{code:'42501'});
    await assert.rejects(()=>enroll(db,requester,{...makeDevice(),endpoint:first.endpoint}),{code:'23505'});
    await assert.rejects(()=>contact(db,worker,'select endpoint from lamthem.push_devices'),{code:'42501'});
    await assert.rejects(()=>rpc(db,worker,'lamthem_push_claim',[key,50]),{code:'42501'});
  });
  const mission=await future(-10);
  const [id]=mission.ids;
  const setState=(invitation,state)=>db.query(
    "update lamthem.invitations set state=$2,decided_at=case when $2='open' then null else clock_timestamp() end where id=$1",
    [invitation,state]);
  await check('Invitation, acceptation et déduplication avec deux connexions concurrentes',async()=>{
    await setState(id,'open');
    await event(db,worker.id,id,'received');
    await event(db,worker.id,id,'received');
    const [a,b]=await Promise.all([claim(db),claim(secondConnection)]);
    const batch=[...a,...b];
    assert.equal(batch.length,2);
    assert.equal(new Set(batch.map(row=>row.id)).size,2);
    assert.equal(await finish(db,batch),2);
    assert.equal(await finish(db,batch),0);
    assert.deepEqual(await openPush(db,worker,batch[0].id),{kind:'invitation',id});
    assert.equal(await openPush(db,other,batch[0].id),null);
    await setState(id,'accepted');
    await event(db,worker.id,id,'accepted');
    await event(db,requester.id,id,'worker_accepted');
    await event(db,requester.id,id,'filled');
    const next=await claim(db);
    assert.equal(next.length,4);
    assert.deepEqual(await openPush(db,requester,next.find(row=>row.kind==='filled').id),{kind:'recruitment',id:mission.job});
    await finish(db,next);
  });
  await check('Invitation fermée et ouverture autorisée après changement d’état',async()=>{
    const closed=(await future(-12)).ids[0];
    await setState(closed,'open');
    await event(db,worker.id,closed,'received');
    await setState(closed,'closed');
    assert.equal((await claim(db)).length,0);
    const result=await db.query("select count(*)::int as n from lamthem.push_deliveries where invitation_id=$1 and status='obsolete'",[closed]);
    assert.equal(result.rows[0].n,2);
  });
  await check('Message, ouverture par le destinataire et nouvelle tentative limitée',async()=>{
    await messages(db,id,worker.id,3);
    const batch=await claim(db);
    assert.deepEqual(batch.map(row=>row.kind),['message']);
    assert.deepEqual(await openPush(db,requester,batch[0].id),{kind:'chat',id});
    assert.equal(await openPush(db,worker,batch[0].id),null);
    assert.equal(await finish(db,batch,'retry'),1);
    assert.equal((await claim(db)).length,0);
    await db.query('update lamthem.push_deliveries set next_at=clock_timestamp() where id=$1',[batch[0].id]);
    const retry=await claim(db);
    assert.equal(retry[0].id,batch[0].id);
    assert.equal(retry[0].attempt,2);
    assert.equal(await finish(db,batch),0);
    await finish(db,retry);
  });
  const reminderKinds=['mission_24h','presence_2h','presence_1h','presence_30m'];
  async function publishReminders(invitation,jobId) {
    const {rows:[{start}]}=await db.query('select min(starts_at) as start from lamthem.job_slots where job_id=$1',[jobId]);
    for(const kind of reminderKinds) {
      const user=kind==='presence_30m'?requester:worker;
      await db.query("insert into lamthem.mission_reminders(invitation_id,kind,recipient_id,first_start,due_at,relevant_until) "+
        "values($1,$2,$3,$4,clock_timestamp()-interval '5 seconds',clock_timestamp()+interval '5 minutes') on conflict(invitation_id,kind) "+
        "do update set due_at=excluded.due_at,relevant_until=excluded.relevant_until",[invitation,kind,user.id,start]);
      await db.query('update lamthem.mission_reminders set processed_at=statement_timestamp(),published_at=statement_timestamp() where invitation_id=$1 and kind=$2',[invitation,kind]);
    }
  }
  await check('H-24, H-2, H-1 et H-30, annulation et reconfirmation',async()=>{
    await publishReminders(id,mission.job);
    const batch=await claim(db);
    assert.equal(batch.length,7);
    assert.equal(new Set(batch.map(row=>row.kind)).size,4);
    await finish(db,batch);
    const cancelled=await future(-14);
    await publishReminders(cancelled.ids[0],cancelled.job);
    await db.query('update lamthem.recruitment_assignments set cancelled_at=greatest(confirmed_at,statement_timestamp()) where invitation_id=$1',cancelled.ids);
    assert.equal((await claim(db)).length,0);
    const present=await future(-16);
    await publishReminders(present.ids[0],present.job);
    await db.query('update lamthem.recruitment_assignments set reconfirmed_at=greatest(confirmed_at,statement_timestamp()) where invitation_id=$1',present.ids);
    const relevant=await claim(db);
    assert.deepEqual(relevant.map(row=>row.kind),['mission_24h','mission_24h']);
    await finish(db,relevant);
  });
  await check('Évaluations et recettes, droit de lecture séparé',async()=>{
    const reported=await job({daysAgo:2,lifecycle:'reported'});
    await db.query('update lamthem.recruitment_assignments set work_confirmed_at=clock_timestamp() where invitation_id=$1',reported.ids);
    const offered=await claim(db);
    assert.equal(offered.length,3);
    assert.ok(offered.every(row=>row.kind==='review_open'));
    await finish(db,offered);
    await rpc(db,worker,'lamthem_submit_review',[worker.id,reported.ids[0],5]);
    assert.equal((await claim(db)).length,0);
    await rpc(db,requester,'lamthem_submit_review',[requester.id,reported.ids[0],4]);
    const released=await claim(db);
    assert.equal(released.length,3);
    assert.ok(released.every(row=>row.kind==='review_published'));
    await finish(db,released);
    const fixture=await future(-20);
    await db.query('insert into lamthem.payment_recipe_jobs(job_id) values($1)',[fixture.job]);
    await event(db,worker.id,fixture.ids[0],'accepted');
    assert.equal((await claim(db)).length,0);
    await db.query('insert into lamthem.push_pilot_trials(job_id) values($1)',[fixture.job]);
    await messages(db,fixture.ids[0],worker.id,1);
    const pilotMessages=await claim(db);
    assert.deepEqual(pilotMessages.map(row=>row.kind),['message']);
    await finish(db,pilotMessages);
    await publishReminders(fixture.ids[0],fixture.job);
    assert.equal((await claim(db)).length,0);
  });
  await check('410, révocation hors ligne et administration isolée',async()=>{
    await messages(db,id,requester.id,1);
    const batch=await claim(db);
    assert.equal(batch.length,2);
    await finish(db,[batch[0]],'invalid');
    await finish(db,[batch[1]]);
    const active=await devices(db,worker);
    assert.equal(active.devices.length,1);
    const remaining=active.devices[0].binding===first.binding?first:second;
    await rpc(db,null,'lamthem_push_revoke',[remaining.binding,randomUUID()]);
    assert.equal((await devices(db,worker)).devices.length,1);
    await rpc(db,null,'lamthem_push_revoke',[remaining.binding,remaining.revoker]);
    assert.equal((await devices(db,worker)).devices.length,0);
    const currentYear=new Date().getUTCFullYear();
    const dates=[currentYear+'-01-01',currentYear+'-12-31'];
    await assert.rejects(()=>rpc(db,users.home,'lamthem_push_admin',dates),{code:'42501'});
    const summary=await rpc(db,users.supervisor,'lamthem_push_admin',dates);
    assert.ok(Number(summary.accepted)>0);
    assert.equal(Number(summary.expired_devices),1);
  });
  const volumes=[];
  for(const count of [30,300,1000]) {
    await db.query('begin');
    try {
      const start=performance.now();
      await db.query("update lamthem.push_devices set enrolled_at=statement_timestamp()-interval '24 hours' where binding=$1",[third.binding]);
      await db.query("insert into lamthem.chat_messages(invitation_id,sender_id,client_key,body,created_at) "+
        "select $1,$2,gen_random_uuid(),'Message fictif',statement_timestamp()-make_interval(secs=>45*n) "+
        "from generate_series(1,$3::int) n",[id,worker.id,count]);
      const preparation=performance.now()-start;
      let deliveries=0, statements=2;
      const drain=performance.now();
      for(let offset=0;offset<count;offset+=50) {
        const {rows:[{batch}]}=await db.query('select public.lamthem_push_claim($1,50) as batch',[key]);
        deliveries+=batch.length;
        await db.query('select public.lamthem_push_finish($1)',[receipts(batch,'accepted')]);
        statements+=2;
      }
      assert.equal(deliveries,count);
      const queue=performance.now()-drain;
      const {rows:[{bytes}]}=await db.query("select pg_total_relation_size('lamthem.push_deliveries')::int as bytes");
      volumes.push({count,preparation,queue,total:preparation+queue,statements,edgeBatches:Math.ceil(count/50),bytes,external:0});
    } finally {
      await db.query('rollback');
    }
  }
  console.log(JSON.stringify(volumes));
  return {groups,volumes};
}
