import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const requester = id(900001);
const worker = id(1);
const outsider = id(900002);
const hours = (time, offset) => new Date(time.getTime() + offset * 3600000);

export async function verifyReminders({ db, open, scheduleSql }) {
  await db.query("begin; set local lamthem.match_fixture='enabled';");
  await db.query("select pg_temp.match_seed(30,((current_date + 2)::timestamp at time zone 'Asia/Ho_Chi_Minh') + interval '16 hours'); commit;");
  const now = (await db.query("select date_trunc('minute',clock_timestamp()) as at")).rows[0].at;
  const first = hours(now, 72);
  const passed = [];
  const reconfirmationMs = [];
  let jobNumber = 980000;

  async function seed({ start = first, confirmedAt = hours(start, -25), people = 1, days = 1, timing = 'planned' } = {}) {
    const job = id(++jobNumber);
    await db.query(`select pg_temp.match_job($1,$2,array(select tstzrange(starts,starts+interval '45 minutes')
      from generate_series(0,$4::int-1) n cross join lateral (select $3::timestamptz+n*interval '1 day' as starts) s),
      'hourly',35000,'',109.193,true,$5)`, [jobNumber,timing,start,days,people]);
    await db.query('insert into lamthem.invitation_recruitments(job_id,job_revision,terms) values($1,1,lamthem.invitation_terms($1))', [job]);
    const wave = randomUUID();
    await db.query("insert into lamthem.invitation_waves values($1,$2,'\\x01','{}')", [job,wave]);
    const offers = (await db.query(`insert into lamthem.invitations(job_id,wave_key,worker_id,radius,distance_m,state,sent_at,expires_at,decided_at)
      select $1,$2,pg_temp.match_id(n),'5000',1000,'accepted',$3::timestamptz-interval '2 minutes',$3::timestamptz+interval '1 minute',$3
      from generate_series(1,$4::int) n returning id,worker_id`, [job,wave,confirmedAt,people])).rows;
    await db.query(`insert into lamthem.recruitment_assignments(invitation_id,confirmed_at)
      select id,$2 from lamthem.invitations where job_id=$1`,[job,confirmedAt]);
    await db.query(`insert into lamthem.match_bookings(worker_id,job_id,starts_at,ends_at)
      select i.worker_id,i.job_id,s.starts_at,s.ends_at from lamthem.invitations i join lamthem.job_slots s using(job_id)
      where i.job_id=$1`,[job]);
    return { job, offer: offers.find(item => item.worker_id === worker).id, start };
  }

  async function actor(client, user, statement, args = [], observed) {
    await client.query('savepoint actor_query');
    try {
      await client.query('set local role authenticated');
      await client.query("select set_config('request.jwt.claim.sub',$1,true)",[user]);
      const started = performance.now();
      const { rows } = await client.query(statement,args);
      observed?.(+(performance.now()-started).toFixed(3));
      await client.query('reset role; release savepoint actor_query');
      return rows[0]?.result;
    } catch (error) {
      await client.query('rollback to savepoint actor_query; release savepoint actor_query');
      throw error;
    }
  }

  const tick = async (time,limit=200,client=db) => (await client.query(
    'select lamthem.process_mission_reminders($1,$2) as result',[time,limit]
  )).rows[0].result;
  const feed = async user => (await actor(db,user,'select public.lamthem_notification_center($1) as result',[user])).notifications;
  const ack = (client,user,offer,owner=user,measure=false) => actor(client,user,
    'select public.lamthem_reconfirm_presence($1,$2) as result',[owner,offer],
    measure ? time => reconfirmationMs.push(time) : undefined);
  const due = async id => (await db.query(
    'select kind,due_at,published_at from lamthem.mission_reminders where invitation_id=$1 order by due_at',[id]
  )).rows;
  const isolated = async (label,run) => {
    await db.query('begin');
    try { await run(); passed.push(label); console.log('OK ' + label); }
    finally { await db.query('rollback'); }
  };

  await isolated('A / M — H−24, persistance et déduplication',async () => {
    const m=await seed();
    await db.query('savepoint failed_tick');
    assert.equal((await tick(hours(first,-24))).created,1);
    await db.query('rollback to savepoint failed_tick');
    assert.equal((await tick(hours(first,-24))).created,1);
    assert.equal((await tick(hours(first,-24))).created,0);
    const items=await feed(worker);
    assert.equal(items.length,1);
    assert.deepEqual([items[0].kind,items[0].invitation,items[0].address],
      ['mission_24h',m.offer,'Địa chỉ thử nghiệm']);
    assert.equal(items[0].individual_vnd,26250);
    assert.deepEqual(await feed(outsider),[]);
  });
  await isolated('B — demande de reconfirmation à H−2',async () => {
    await seed();
    assert.equal((await tick(hours(first,-2))).created,1);
    assert.deepEqual((await feed(worker)).map(n=>n.kind),['presence_2h']);
    assert.deepEqual(await feed(requester),[]);
  });
  await isolated('C — reconfirmation avant H−1 et répétition sans réécriture',async () => {
    const start=hours(now,1.5);
    const m=await seed({start,confirmedAt:hours(start,-3)});
    await tick(hours(start,-2));
    const firstAck=await ack(db,worker,m.offer,worker,true);
    assert.equal(firstAck.status,'reconfirmed');
    assert.deepEqual(await ack(db,worker,m.offer),firstAck);
    assert.equal((await tick(hours(start,-1))).created,0);
    assert.equal((await tick(hours(start,-0.5))).created,0);
    const jobProgress=await actor(db,requester,'select public.lamthem_reminder_recruitment_progress($1,$2) as result',[requester,m.job]);
    assert.equal(jobProgress.invitations[0].presence.state,'reconfirmed');
    assert.deepEqual(await feed(requester),[]);
  });
  await isolated('D / E — relance, alerte par travailleur et silence sans annulation',async () => {
    const m=await seed({people:3,days:2});
    await tick(hours(first,-2));
    await tick(hours(first,-1));
    assert.deepEqual((await feed(worker)).map(n=>n.kind),['presence_1h','presence_2h']);
    assert.equal((await tick(hours(first,-0.5))).created,3);
    const reminders=await feed(requester);
    assert.equal(reminders.filter(n=>n.kind==='presence_30m' && n.job===m.job && n.address===null).length,3);
    assert.equal((await tick(first)).created,0);
    const {rows:[remaining]}=await db.query(`select (select count(*)::int from lamthem.match_bookings where job_id=$1) as slots,
      (select count(*)::int from lamthem.invitations where job_id=$1 and state='accepted') as accepted,
      (select count(*)::int from lamthem.invitation_waves where job_id=$1) as waves`,[m.job]);
    assert.deepEqual(remaining,{slots:6,accepted:3,waves:1});
  });
  await isolated('F — acceptation tardive et seul jalon futur',async () => {
    const m=await seed({confirmedAt:hours(first,-0.75)});
    assert.deepEqual((await due(m.offer)).map(item=>item.kind),['presence_30m']);
    assert.equal((await tick(hours(first,-0.5))).created,1);
    assert.equal((await feed(requester))[0].kind,'presence_30m');
    assert.deepEqual(await feed(worker),[]);
  });
  await isolated('G — mission immédiate, aucun rappel passé',async () => {
    const start=hours(now,0.25);
    const m=await seed({timing:'instant',start,confirmedAt:now});
    assert.deepEqual(await due(m.offer),[]);
    assert.equal((await ack(db,worker,m.offer,worker,true)).status,'reconfirmed');
    const next=await actor(db,worker,'select public.lamthem_upcoming_reminder_mission($1) as result',[worker]);
    assert.equal(next.upcoming.id,m.offer);
  });
  await isolated('H — engagement sur plusieurs jours, uniquement le premier créneau',async () => {
    const m=await seed({days:3});
    assert.deepEqual((await due(m.offer)).map(item=>[item.kind,item.due_at.toISOString()]),
      [-24,-2,-1,-0.5].map((offset,index)=>[['mission_24h','presence_2h','presence_1h','presence_30m'][index],hours(first,offset).toISOString()]));
    const result=await tick(hours(first,24));
    assert.deepEqual(result,{assignments:1,created:0,skipped:4});
    assert.equal((await tick(hours(first,48))).assignments,0);
    assert.equal((await db.query('select count(*)::int as n from lamthem.match_bookings where job_id=$1',[m.job])).rows[0].n,3);
  });
  await isolated('V — droits sur les affectations, les données et le planificateur',async () => {
    const m=await seed();
    await assert.rejects(ack(db,outsider,m.offer),{code:'42501'});
    await assert.rejects(ack(db,outsider,m.offer,worker),{code:'42501'});
    await assert.rejects(actor(db,outsider,'select public.lamthem_reminder_invitation_detail($1,$2) as result',[outsider,m.offer]),{code:'42501'});
    await assert.rejects(actor(db,worker,'select lamthem.process_mission_reminders() as result'),{code:'42501'});
    await assert.rejects(actor(db,worker,'select * from lamthem.mission_reminders'),{code:'42501'});
    await assert.rejects(actor(db,worker,'update lamthem.recruitment_assignments set reconfirmed_at=now()'),{code:'42501'});
    assert.equal((await ack(db,worker,m.offer)).status,'too_early');
  });

  const other=await open();
  const competing=await open();
  const start=hours(now,1.5);
  const m=await seed({start,confirmedAt:hours(start,-1.9)});
  await other.query('begin');
  const confirmation=await ack(other,worker,m.offer,worker,true);
  assert.equal(confirmation.status,'reconfirmed');
  const duplicate=competing.query('begin').then(()=>ack(competing,worker,m.offer));
  assert.equal((await tick(hours(start,-1))).assignments,0);
  await other.query('commit');
  assert.deepEqual(await duplicate,confirmation);
  await competing.query('commit');
  assert.equal((await tick(hours(start,-1))).created,0);
  assert.equal((await tick(hours(start,-0.5))).created,0);
  await other.query('begin');
  const reopened=await actor(other,worker,'select public.lamthem_reminder_invitation_detail($1,$2) as result',[worker,m.offer]);
  await other.query('rollback');
  assert.equal(reopened.invitation.presence.reconfirmed_at,confirmation.reconfirmed_at);
  passed.push('W — reconnexion PostgreSQL et double reconfirmation face au rappel');
  console.log('OK W — reconnexion PostgreSQL et double reconfirmation face au rappel');

  const released=await seed({start:hours(now,26)});
  await other.query('begin');
  await other.query('select from lamthem.recruitment_assignments where invitation_id=$1 for no key update',[released.offer]);
  await other.query('delete from lamthem.match_bookings where job_id=$1',[released.job]);
  assert.equal((await tick(hours(released.start,-24))).assignments,0);
  await other.query('commit');
  const discarded=await tick(hours(released.start,-24));
  assert.equal(discarded.created,0);
  assert.ok(discarded.skipped>=1);
  assert.ok((await due(released.offer)).every(item=>item.published_at===null));
  passed.push('Garde planificateur — réservation libérée dans une autre transaction');
  console.log('OK garde planificateur — libération simulée et verrous indépendants');

  if (scheduleSql) {
    await db.query(`create schema cron;
      create table cron.job(jobname text primary key,username text,database text,schedule text,command text,active boolean);
      insert into cron.job values('lamthem_live_availability_cleanup',current_user,current_database(),'*/5 * * * *','gps fixture',true);
      create function cron.schedule(job_name text,job_schedule text,job_command text) returns bigint language sql as $$
        insert into cron.job values(job_name,current_user,current_database(),job_schedule,job_command,true) returning 1::bigint
      $$;`);
    await db.query("update lamthem.jobs set description='RECETTE P7 — fixture' where id=$1",[released.job]);
    await assert.rejects(db.query(scheduleSql),{message:/LAMTHEM_PHASE_7_TEST_REMINDERS_PENDING/});
    await db.query('rollback');
    await db.query("update lamthem.jobs set description='Công việc thử nghiệm' where id=$1",[released.job]);
    await db.query(scheduleSql);
    await db.query(scheduleSql);
    const jobs=(await db.query('table cron.job')).rows;
    assert.equal(jobs.length,2);
    assert.equal(jobs.find(item=>item.jobname==='lamthem_live_availability_cleanup').command,'gps fixture');
    assert.equal(jobs.find(item=>item.jobname==='lamthem_mission_reminders').schedule,'* * * * *');
    passed.push('Cron local simulé — activation unique et garde RECETTE P7');
    console.log('OK Cron local simulé — activation unique et garde RECETTE P7');
  }

  const measurements=[];
  for (const size of [30,300,1000]) {
    await db.query('begin');
    try {
      const benchFirst=hours(first,24*30);
      await db.query(`insert into auth.users(id,email)
        select pg_temp.match_id(991000+n),'reminder-'||n||'@example.invalid' from generate_series(1,$1::int) n`,[size]);
      await db.query(`insert into lamthem.profiles(user_id,display_name,city)
        select pg_temp.match_id(991000+n),'Người làm thử nghiệm','Nha Trang' from generate_series(1,$1::int) n`,[size]);
      await db.query(`select pg_temp.match_job(997000+n,'planned',array[tstzrange($2,$2::timestamptz+interval '1 hour')],
        'hourly',35000,'',109.193,true,10) from generate_series(1,ceil($1::numeric/10)::int) n`,[size,benchFirst]);
      await db.query(`insert into lamthem.invitation_recruitments(job_id,job_revision,terms)
        select pg_temp.match_id(997000+n),1,lamthem.invitation_terms(pg_temp.match_id(997000+n))
        from generate_series(1,ceil($1::numeric/10)::int) n`,[size]);
      await db.query(`insert into lamthem.invitation_waves(job_id,request_key,payload_hash,receipt)
        select pg_temp.match_id(997000+n),pg_temp.match_id(997000+n),'\\x01','{}'
        from generate_series(1,ceil($1::numeric/10)::int) n`,[size]);
      await db.query(`insert into lamthem.invitations(job_id,wave_key,worker_id,radius,distance_m,state,sent_at,expires_at,decided_at)
        select pg_temp.match_id(997000+((n-1)/10)+1),pg_temp.match_id(997000+((n-1)/10)+1),pg_temp.match_id(991000+n),
          '5000',1000,'accepted',$2::timestamptz-interval '2 minutes',$2::timestamptz+interval '1 minute',$2
        from generate_series(1,$1::int) n`,[size,hours(benchFirst,-25)]);
      await db.query(`insert into lamthem.recruitment_assignments(invitation_id,confirmed_at)
        select id,decided_at from lamthem.invitations where worker_id between pg_temp.match_id(991001) and pg_temp.match_id(991000+$1::int)`,[size]);
      await db.query(`insert into lamthem.match_bookings(worker_id,job_id,starts_at,ends_at)
        select worker_id,job_id,$2,$2::timestamptz+interval '1 hour' from lamthem.invitations
        where worker_id between pg_temp.match_id(991001) and pg_temp.match_id(991000+$1::int)`,[size,benchFirst]);
      // Keep earlier scenarios from adding work to this isolated queue measurement.
      await db.query("update lamthem.mission_reminders set processed_at=clock_timestamp() where first_start<>$1 and processed_at is null",[benchFirst]);
      let created=0;
      const duration=[];
      for (let batch=0;batch<Math.ceil(size/200);batch++) {
        const began=performance.now();
        created+=(await tick(hours(benchFirst,-24))).created;
        duration.push(+(performance.now()-began).toFixed(3));
      }
      assert.equal(created,size);
      measurements.push({assignments:size,calls:duration.length,created,ms:duration,externalCalls:0});
    } finally { await db.query('rollback'); }
  }
  return { passed, measurements, reconfirmationMs };
}
