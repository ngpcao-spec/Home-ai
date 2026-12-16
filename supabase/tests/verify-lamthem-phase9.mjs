import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const id = number => '00000000-0000-4000-8000-' + String(number).padStart(12, '0');
const owner = id(900001);
const firstWorker = id(1);
const secondWorker = id(2);
const other = id(900002);
const at = (date, minutes) => new Date(date.getTime() + minutes * 60000);

export async function verifyMissionLifecycle({ db, open, down }) {
  await db.query(await readFile(new URL('./fixtures/lamthem_phase6_matching.sql', import.meta.url), 'utf8'));
  await db.query("begin; set local lamthem.match_fixture='enabled'; select pg_temp.match_seed(30,clock_timestamp()); commit;");
  const dates = (await db.query(`select clock_timestamp() as now,
    date_trunc('day',clock_timestamp() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh' as midnight,
    ((clock_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date+3+time '10:00') at time zone 'Asia/Ho_Chi_Minh' as future`)).rows[0];
  const sameDay = new Date(Math.max(dates.midnight.getTime(), dates.now.getTime() - 300000));
  const passes = [];
  const metrics = { depart: [], arrive: [], requester: [], confirm_work: [], interrupt: [], agree_interruption: [] };
  let number = 990000;

  async function seed({ start = sameDay, end = at(dates.now, 40), days = 1, workers = [firstWorker],
    people = workers.length, mode = 'manual', coordinate = true } = {}) {
    const n = ++number;
    const job = id(n);
    await db.query(`select pg_temp.match_job($1,'planned',array(select tstzrange($2::timestamptz+d*interval '1 day',
      $3::timestamptz+d*interval '1 day') from generate_series(0,$4::int-1) d),'hourly',35000,'',109.193,$5,$6)`,
    [n,start,end,days,coordinate,people]);
    await db.query('insert into lamthem.invitation_recruitments(job_id,job_revision,terms) values($1,1,lamthem.invitation_terms($1))',[job]);
    const wave = randomUUID();
    await db.query("insert into lamthem.invitation_waves values($1,$2,'\\x01',jsonb_build_object('mode',$3::text))",[job,wave,mode]);
    const offers = [];
    for (const worker of workers) {
      const offer = randomUUID();
      const confirmed = new Date(Math.min(at(start,-1560).getTime(),at(dates.now,-1).getTime()));
      await db.query(`insert into lamthem.invitations(id,job_id,wave_key,worker_id,radius,distance_m,state,sent_at,expires_at,decided_at)
        values($1,$2,$3,$4,'5000',1200,'accepted',$5::timestamptz-interval '1 minute',$5::timestamptz+interval '1 minute',$5)`,
      [offer,job,wave,worker,confirmed]);
      await db.query('insert into lamthem.recruitment_assignments(invitation_id,confirmed_at) values($1,$2)',[offer,confirmed]);
      await db.query(`insert into lamthem.match_bookings(worker_id,job_id,starts_at,ends_at)
        select $1,job_id,starts_at,ends_at from lamthem.job_slots where job_id=$2`,[worker,job]);
      offers.push(offer);
    }
    return { job, offers };
  }

  async function role(client, databaseRole, actor, query, params, measured) {
    await client.query('begin');
    try {
      await client.query('set local role ' + databaseRole);
      if (actor) await client.query("select set_config('request.jwt.claim.sub',$1,true)",[actor]);
      const start = performance.now();
      const result = await client.query(query,params);
      measured?.push(+(performance.now() - start).toFixed(3));
      await client.query('commit');
      return result.rows[0]?.value;
    } catch (error) {
      await client.query('rollback');
      throw error;
    }
  }

  const rpc = (client, actor, name, args, measured) => role(client,'authenticated',actor,
    `select public.${name}(${[actor,...args].map((_,i)=>'$'+(i+1)).join(',')}) as value`,[actor,...args],measured);
  const action = (client,actor,offer,operation) => rpc(client,actor,'lamthem_mission_action',[offer,operation],metrics[operation]);
  const progress = (client,job) => rpc(client,owner,'lamthem_mission_recruitment_progress',[job],metrics.requester);
  const detail = (client,actor,offer) => rpc(client,actor,'lamthem_mission_invitation_detail',[offer]);
  const claim = (client,actor,offer) => role(client,'service_role',null,
    'select public.lamthem_claim_departure_estimate($1,$2) as value',[actor,offer]);
  const store = (client,actor,offer,seconds) => role(client,'service_role',null,
    'select public.lamthem_record_departure_estimate($1,$2,$3) as value',[actor,offer,seconds]);
  const events = async (offer,kind) => (await db.query('select count(*)::int as n from lamthem.invitation_events where invitation_id=$1 and kind=$2',[offer,kind])).rows[0].n;
  const count = async (job,worker) => (await db.query('select count(*)::int as n from lamthem.match_bookings where job_id=$1 and worker_id=$2',[job,worker])).rows[0].n;
  const pass = label => { passes.push(label); console.log('OK ' + label); };
  const a = await open();
  const b = await open();

  const reminderStart = at(dates.now,45);
  const reminder = await seed({ start: reminderStart, end: at(reminderStart,30), workers:[id(6)] });
  assert.equal((await rpc(a,id(6),'lamthem_reconfirm_presence',reminder.offers)).status,'reconfirmed');
  const next = await rpc(a,id(6),'lamthem_mission_upcoming',[]);
  assert.equal(next.upcoming.mission.state,'reconfirmed');
  assert.equal(next.upcoming.id,reminder.offers[0]);
  pass('A — prochaine mission et reconfirmation phase 8');

  const journey = await seed({workers:[firstWorker,secondWorker]});
  const [one,two] = journey.offers;
  const liveBefore = (await db.query('select * from lamthem.live_availability where user_id=$1',[firstWorker])).rows;
  const departures = await Promise.all([action(a,firstWorker,one,'depart'),action(b,firstWorker,one,'depart')]);
  assert.deepEqual(departures.map(x=>x.status).sort(),['already_recorded','recorded']);
  assert.ok(departures.some(x=>x.estimate));
  assert.equal(await events(one,'worker_departed'),1);
  assert.equal(await claim(a,other,one),null);
  const claims = await Promise.all([claim(a,firstWorker,one),claim(b,firstWorker,one)]);
  assert.equal(claims.filter(Boolean).length,1);
  assert.equal(await store(a,firstWorker,one,720),true);
  assert.equal(await store(b,firstWorker,one,180),false);
  const requester = await progress(a,journey.job);
  const worker = requester.invitations.find(i=>i.id===one).mission;
  assert.equal(worker.state,'departed');
  assert.equal(worker.estimate_seconds,720);
  assert.equal(Date.parse(worker.estimated_arrival_at)-Date.parse(worker.departed_at),720000);
  assert.deepEqual(worker.actions,[]);
  assert.doesNotMatch(JSON.stringify(requester),/latitude|longitude|address|position/);
  assert.equal(requester.invitations.find(i=>i.id===two).mission.state,'confirmed');
  pass('B / C / D / G / L — départ atomique, estimation unique et états individuels');

  const noDestination = await seed({coordinate:false, workers:[id(3)]});
  const noPoint = await action(a,id(3),noDestination.offers[0],'depart');
  assert.equal(noPoint.status,'recorded');
  assert.equal(noPoint.estimate,false);
  assert.equal(await claim(a,id(3),noDestination.offers[0]),null);
  const noRoute = await seed({workers:[id(4)]});
  await action(a,id(4),noRoute.offers[0],'depart');
  assert.ok(await claim(a,id(4),noRoute.offers[0]));
  assert.equal(await claim(b,id(4),noRoute.offers[0]),null);
  assert.equal((await detail(b,id(4),noRoute.offers[0])).invitation.mission.estimate_status,'unavailable');
  pass('E / F — départ sans destination ou sans estimation et échec non relancé');

  assert.equal((await action(a,firstWorker,one,'arrive')).status,'recorded');
  assert.equal((await action(b,firstWorker,one,'arrive')).status,'already_recorded');
  assert.equal(await events(one,'worker_arrived'),1);
  assert.equal((await action(a,secondWorker,two,'arrive')).status,'recorded');
  const direct = (await detail(b,secondWorker,two)).invitation.mission;
  assert.equal(direct.state,'arrived');
  assert.equal(direct.departed_at,null);
  assert.equal((await action(b,secondWorker,two,'depart')).status,'not_available');
  assert.equal((await action(a,firstWorker,one,'start')).status,'recorded');
  assert.equal((await action(a,firstWorker,one,'report')).status,'not_available');
  const persisted = (await detail(await open(),firstWorker,one)).invitation.mission;
  assert.equal(persisted.state,'working');
  assert.equal(persisted.estimate_seconds,720);
  assert.ok(persisted.arrived_at && persisted.started_at);
  assert.deepEqual((await db.query('select * from lamthem.live_availability where user_id=$1',[firstWorker])).rows,liveBefore);
  pass('I / J / K / N — arrivée directe sans GPS, idempotence et relecture');

  const multi = await seed({start:at(sameDay,-1440),end:at(dates.now,-1400),days:2,workers:[id(5)]});
  assert.equal((await action(a,id(5),multi.offers[0],'arrive')).status,'not_available');
  assert.equal((await action(a,id(5),multi.offers[0],'report')).status,'not_available');
  assert.equal(await count(multi.job,id(5)),2);
  pass('M — une arrivée le premier jour et aucun achèvement prématuré');

  await assert.rejects(action(a,other,one,'arrive'),{code:'42501'});
  await assert.rejects(action(a,owner,one,'cancel'),{code:'42501'});
  await assert.rejects(detail(a,other,one),{code:'42501'});
  await assert.rejects(rpc(a,other,'lamthem_mission_recruitment_progress',[journey.job]),{code:'42501'});
  await assert.rejects(role(a,'authenticated',firstWorker,'select public.lamthem_claim_departure_estimate($1,$2)',[firstWorker,one]),{code:'42501'});
  await assert.rejects(role(a,'authenticated',firstWorker,'update lamthem.recruitment_assignments set arrived_at=now()'),{code:'42501'});
  await assert.rejects(role(a,'anon',null,'select public.lamthem_mission_action($1,$2,$3)',[firstWorker,one,'cancel']),{code:'42501'});
  pass('O — refus des appels directs anonymes, tiers et opérations privilégiées');

  const futureEnd = at(dates.future,30);
  const automatic = await seed({start:dates.future,end:futureEnd,days:2,workers:[firstWorker,secondWorker],people:3,mode:'auto'});
  // Earlier waves stored their mode only in the idempotency hash.
  await db.query(`with legacy as (
    select jsonb_build_array(lamthem.match_candidate_key($1,$2),lamthem.match_candidate_key($1,$3)) as candidates
  ) update lamthem.invitation_waves w set receipt=jsonb_build_object('candidates',legacy.candidates),
    payload_hash=sha256(convert_to(jsonb_build_array('auto','5000',false,'[]'::jsonb,legacy.candidates)::text,'UTF8'))
    from legacy where w.job_id=$1`, [automatic.job,firstWorker,secondWorker]);
  const oldCalendar = (await db.query('select day_key,slots from lamthem.schedule_rules where user_id=$1 order by day_key',[firstWorker])).rows;
  const cancelled = await Promise.all([action(a,firstWorker,automatic.offers[0],'cancel'),action(b,firstWorker,automatic.offers[0],'cancel')]);
  assert.deepEqual(cancelled.map(r=>r.status).sort(),['already_recorded','recorded']);
  assert.equal(cancelled.find(r=>r.status==='recorded').replacement,'sent');
  assert.equal(await events(automatic.offers[0],'worker_cancelled'),1);
  assert.equal(await count(automatic.job,firstWorker),0);
  assert.equal(await count(automatic.job,secondWorker),2);
  assert.deepEqual((await db.query('select day_key,slots from lamthem.schedule_rules where user_id=$1 order by day_key',[firstWorker])).rows,oldCalendar);
  const slots = await progress(a,automatic.job);
  assert.equal(slots.confirmed,1);
  assert.equal(slots.remaining,2);
  assert.equal(slots.invitations.filter(i=>i.state==='open').length,2);
  assert.equal(slots.invitations.find(i=>i.id===automatic.offers[0]).state,'cancelled');
  assert.equal((await detail(a,firstWorker,automatic.offers[0])).invitation.mission.state,'cancelled');
  assert.equal((await rpc(a,firstWorker,'lamthem_mission_inbox',[true,null])).invitations.find(i=>i.id===automatic.offers[0]).state,'cancelled');
  const replacement = (await db.query(`select id,worker_id from lamthem.invitations where job_id=$1 and state='open'
    order by sent_at,id limit 1`, [automatic.job])).rows[0];
  assert.equal((await rpc(a,replacement.worker_id,'lamthem_respond_invitation',[replacement.id,true])).status,'accepted');
  assert.equal(await count(automatic.job,replacement.worker_id),2);
  assert.equal((await progress(a,automatic.job)).confirmed,2);
  pass('P / Q — double demande d’annulation, une place libérée et reprise de tous les créneaux');

  const simultaneousWorkers = [id(11),id(12),id(13)];
  const simultaneous = await seed({start:dates.future,end:futureEnd,days:2,workers:simultaneousWorkers});
  assert.ok((await Promise.all([action(a,simultaneousWorkers[0],simultaneous.offers[0],'cancel'),
    action(b,simultaneousWorkers[1],simultaneous.offers[1],'cancel')])).every(x=>x.status==='recorded'));
  assert.equal(await count(simultaneous.job,simultaneousWorkers[0]),0);
  assert.equal(await count(simultaneous.job,simultaneousWorkers[1]),0);
  assert.equal(await count(simultaneous.job,simultaneousWorkers[2]),2);
  assert.equal((await progress(a,simultaneous.job)).remaining,2);
  pass('P / Q complément — deux travailleurs distincts se désistent, la troisième affectation est intacte');

  const favorites = await seed({start:dates.future,end:futureEnd,workers:[id(5)],mode:'favorites'});
  const cancelledFavorite = await action(a,id(5),favorites.offers[0],'cancel');
  assert.equal(cancelledFavorite.replacement,'selection_required');
  const favoriteProgress = await progress(a,favorites.job);
  assert.equal(favoriteProgress.replacement.mode,'favorites');
  assert.equal(favoriteProgress.invitations.length,1);

  const stopped = await seed({start:dates.future,end:futureEnd,workers:[id(10)],mode:'auto'});
  await db.query('update lamthem.invitation_recruitments set stopped_at=now() where job_id=$1',[stopped.job]);
  assert.equal((await action(a,id(10),stopped.offers[0],'cancel')).replacement,'stopped');
  assert.equal((await progress(a,stopped.job)).invitations.length,1);
  pass('P complément — favoris sans élargissement, arrêt respecté');

  const pastStart = at(dates.now,-120);
  const past = await seed({start:pastStart,end:at(dates.now,-60),workers:[id(7)]});
  await db.query(`update lamthem.recruitment_assignments set arrived_at=$2,work_started_at=$2 where invitation_id=$1`,[past.offers[0],pastStart]);
  assert.equal((await progress(a,past.job)).mission.state,'scheduled_end');
  assert.equal((await action(a,id(7),past.offers[0],'cancel')).status,'not_available');
  assert.equal((await action(a,id(7),past.offers[0],'report')).status,'recorded');
  const reported = await progress(a,past.job);
  assert.equal(reported.mission.state,'reported');
  assert.equal(await count(past.job,id(7)),1);
  assert.doesNotMatch(JSON.stringify(reported),/paid|payment|payout/);
  pass('T — déclaration distincte de la fin horaire, réservation et rémunération historiques');

  const raceStart = at(dates.now,70);
  const race = await seed({start:raceStart,end:at(raceStart,20),workers:[id(9)]});
  await a.query('begin');
  await a.query('set local role authenticated');
  await a.query("select set_config('request.jwt.claim.sub',$1,true)",[id(9)]);
  await a.query("select public.lamthem_mission_action($1,$2,'cancel')",[id(9),race.offers[0]]);
  await db.query('select lamthem.process_mission_reminders($1,200)',[at(raceStart,-55)]);
  await a.query('commit');
  await db.query('select lamthem.process_mission_reminders($1,200)',[at(raceStart,-54)]);
  const outcomes = (await db.query(`select invitation_id,kind,processed_at,published_at from lamthem.mission_reminders
    where invitation_id=any($1::uuid[])`,[[race.offers[0],reminder.offers[0],one,two]])).rows;
  assert.ok(outcomes.filter(r=>r.invitation_id===race.offers[0]).every(r=>r.processed_at && !r.published_at));
  assert.ok(outcomes.filter(r=>r.kind!=='mission_24h' && [reminder.offers[0],one,two].includes(r.invitation_id)).every(r=>!r.published_at));
  pass('U — concurrence Cron et annulation, présence et rappels compatibles');

  const resolve = (client, actor, offer, operation, reason = null) => rpc(client, actor, 'lamthem_mission_resolution', [offer, operation, reason], metrics[operation]);
  const began = at(dates.now,-60);
  async function engaged({ ended = false, people = [firstWorker], days = 1 } = {}) {
    const mission = await seed({start:began,end:at(dates.now,ended?-10:20),days,workers:people});
    await db.query(`update lamthem.recruitment_assignments set arrived_at=$2,work_started_at=$2
      where invitation_id=any($1::uuid[])`,[mission.offers,began]);
    return mission;
  }

  const finished = await engaged({ended:true,people:[firstWorker,secondWorker]});
  const [reportedOffer,otherOffer] = finished.offers;
  assert.equal((await progress(a,finished.job)).mission.state,'scheduled_end');
  assert.equal((await resolve(a,owner,reportedOffer,'confirm_work')).status,'not_available');
  assert.equal((await action(a,firstWorker,reportedOffer,'report')).status,'recorded');
  await assert.rejects(resolve(a,firstWorker,reportedOffer,'confirm_work'),{code:'42501'});
  await assert.rejects(resolve(a,other,reportedOffer,'confirm_work'),{code:'42501'});
  const confirms=await Promise.all([resolve(a,owner,reportedOffer,'confirm_work'),resolve(b,owner,reportedOffer,'confirm_work')]);
  assert.deepEqual(confirms.map(x=>x.status).sort(),['already_recorded','recorded']);
  assert.equal(await events(reportedOffer,'work_confirmed'),1);
  const confirmed=(await detail(b,firstWorker,reportedOffer)).invitation.mission;
  assert.equal(confirmed.state,'work_confirmed');
  assert.equal(confirmed.settlement_status,'pending');
  assert.equal((await detail(b,secondWorker,otherOffer)).invitation.mission.state,'scheduled_end');
  assert.notEqual((await progress(a,finished.job)).mission.state,'resolved');
  assert.equal(await count(finished.job,firstWorker),1);
  assert.equal(await count(finished.job,secondWorker),1);
  pass('Finalisation F/G/I/M/O/P/R — déclaration explicite, confirmation idempotente et règlement en attente');

  assert.equal((await action(b,secondWorker,otherOffer,'report')).status,'recorded');
  await assert.rejects(resolve(a,owner,otherOffer,'dispute_work','  '),{code:'22023'});
  const dispute=await resolve(a,owner,otherOffer,'dispute_work','La réalisation doit être vérifiée.');
  assert.equal(dispute.status,'recorded');
  assert.equal((await resolve(a,owner,otherOffer,'confirm_work')).status,'not_available');
  assert.equal((await resolve(b,owner,otherOffer,'dispute_work','Un autre texte')).status,'already_recorded');
  const disputed=(await detail(b,secondWorker,otherOffer)).invitation.mission;
  assert.equal(disputed.state,'work_disputed');
  assert.equal(disputed.work_dispute_reason,'La réalisation doit être vérifiée.');
  assert.equal(disputed.settlement_status,null);
  assert.equal((await progress(a,finished.job)).mission.state,'disputed');
  pass('Finalisation H — désaccord de réalisation enregistré, état litigieux durable');

  const multiDay=await engaged({days:3,people:[firstWorker,secondWorker]});
  const [interrupted,continuing]=multiDay.offers;
  await assert.rejects(resolve(b,other,interrupted,'interrupt','Tiers'),{code:'42501'});
  assert.equal((await resolve(a,firstWorker,interrupted,'interrupt','Je ne peux pas continuer.')).status,'recorded');
  assert.equal((await action(a,firstWorker,interrupted,'report')).status,'not_available');
  assert.equal(await count(multiDay.job,firstWorker),3);
  await assert.rejects(resolve(a,firstWorker,interrupted,'agree_interruption'),{code:'42501'});
  const agreements=await Promise.all([resolve(a,owner,interrupted,'agree_interruption'),resolve(b,owner,interrupted,'agree_interruption')]);
  assert.deepEqual(agreements.map(x=>x.status).sort(),['already_recorded','recorded']);
  const end=(await detail(a,firstWorker,interrupted)).invitation.mission;
  assert.equal(end.state,'interrupted');
  assert.equal(end.interruption.reported_by,'worker');
  assert.equal(end.interruption.released_slots.length,2);
  assert.equal(end.settlement_status,null);
  assert.equal((await detail(b,secondWorker,continuing)).invitation.mission.state,'working');
  assert.equal(await count(multiDay.job,firstWorker),1);
  assert.equal(await count(multiDay.job,secondWorker),3);
  assert.equal(await events(interrupted,'interruption_agreed'),1);
  assert.equal((await progress(a,multiDay.job)).invitations.length,2);
  pass('Finalisation J/K/M/N/S — accord explicite, seuls les deux créneaux futurs concernés sont libérés');

  const contested=await engaged({days:2});
  const contestedOffer=contested.offers[0];
  assert.equal((await resolve(a,owner,contestedOffer,'interrupt','Interruption signalée par le demandeur.')).status,'recorded');
  assert.equal((await resolve(b,firstWorker,contestedOffer,'dispute_interruption','Je conteste cette interruption.')).status,'recorded');
  assert.equal((await resolve(a,firstWorker,contestedOffer,'agree_interruption')).status,'not_available');
  const contestedState=(await detail(b,firstWorker,contestedOffer)).invitation.mission;
  assert.equal(contestedState.state,'interruption_disputed');
  assert.equal(contestedState.interruption.reported_by,'requester');
  assert.equal(contestedState.interruption.dispute_reason,'Je conteste cette interruption.');
  assert.equal(await count(contested.job,firstWorker),2);
  pass('Finalisation L — le désaccord conserve les réservations et interdit une clôture forcée');

  const raceReport=await engaged({ended:true});
  const rr=raceReport.offers[0];
  const parallel=await Promise.all([action(a,firstWorker,rr,'report'),resolve(b,owner,rr,'interrupt','Vérifier le travail interrompu.')]);
  assert.equal(parallel[1].status,'recorded');
  assert.ok(['recorded','not_available'].includes(parallel[0].status));
  assert.equal((await detail(a,firstWorker,rr)).invitation.mission.state,'interruption_pending');
  assert.equal((await resolve(b,owner,rr,'confirm_work')).status,'not_available');
  const raceConfirm=await engaged({ended:true});
  const rc=raceConfirm.offers[0];
  assert.equal((await action(a,firstWorker,rc,'report')).status,'recorded');
  const finalRace=await Promise.all([resolve(a,owner,rc,'confirm_work'),resolve(b,firstWorker,rc,'interrupt','Interruption concurrente.')]);
  assert.deepEqual(finalRace.map(x=>x.status).sort(),['not_available','recorded']);
  assert.ok(['work_confirmed','interruption_pending'].includes((await detail(b,firstWorker,rc)).invitation.mission.state));
  pass('Finalisation concurrence — réalisation, confirmation et interruption sérialisées');

  await assert.rejects(db.query(down),/LAMTHEM_PHASE_9_HAS_HISTORY/);
  await db.query('rollback');
  pass('Retour arrière destructif refusé après écriture de l’historique');
  console.log(JSON.stringify({ passes, metrics, externalCalls:0 }));
  return { passes, metrics };
}
