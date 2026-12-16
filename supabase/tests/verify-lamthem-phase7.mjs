import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';

const id = number => '00000000-0000-4000-8000-' + String(number).padStart(12, '0');
const owner = id(900001);
const outsider = id(900002);
const candidate = (job, worker) => createHash('sha256').update(id(job) + ':' + id(worker)).digest('hex');
const waveSql = 'select public.lamthem_invitation_wave($1,$2,$3,$4,$5,$6,$7,$8) as data';
const responseSql = 'select public.lamthem_respond_invitation($1,$2,$3) as data';
const inboxSql = 'select public.lamthem_invitation_inbox($1,false,null,$2) as data';
const progressSql = 'select public.lamthem_invitation_progress($1,$2) as data';

async function actorQuery(db, actor, sql, args, onQuery) {
  await db.query('begin');
  try {
    await db.query('set local role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [actor]);
    const began = performance.now();
    const result = await db.query(sql, args);
    onQuery?.(performance.now() - began);
    await db.query('commit');
    return result.rows[0]?.data;
  } catch (error) {
    await db.query('rollback');
    throw error;
  }
}

// The supplied administrator connection and open() must point to the same disposable PostgreSQL cluster.
export async function verifyInvitations({ db, open }) {
  const results = [];
  const timings = { send: [], accept: [], concurrent: [], booking_sql: [], closing_sql: [] };
  const logPlan = notice => {
    const message = notice.message ?? '';
    if (!message.startsWith('duration:')) return;
    const numeric = Number(message.match(/duration:\s*([\d.]+)\s*ms/)?.[1]);
    if (!Number.isFinite(numeric)) return;
    if (/Query Text: insert into lamthem\.match_bookings\(/i.test(message)) timings.booking_sql.push(numeric);
    if (/Query Text:\s*with closed as/i.test(message)) timings.closing_sql.push(numeric);
  };
  const connections = await Promise.all(Array.from({ length: 12 }, () => open()));
  let nestedPlans = true;
  for (const connection of [db, ...connections]) {
    try {
      await connection.query("load 'auto_explain'; set auto_explain.log_min_duration = '0ms'; set auto_explain.log_nested_statements = on; set auto_explain.log_level = 'notice';");
      connection.on('notice', logPlan);
    } catch {
      nestedPlans = false;
    }
  }
  const check = async (name, run) => {
    await run();
    results.push(name);
    console.log('OK ' + name);
  };
  const rpc = (actor, sql, params = [], connection = db, track) =>
    actorQuery(connection, actor, sql, [actor, ...params], track ? ms => timings[track].push(ms) : undefined);
  const person = async (job, worker) => (await db.query(
    'select id from lamthem.invitations where job_id=$1 and worker_id=$2', [id(job), id(worker)]
  )).rows[0]?.id;
  const respond = async (worker, invitation, accept = true, connection = db) =>
    rpc(id(worker), responseSql, [invitation, accept], connection, 'accept');
  const status = async job => rpc(owner, progressSql, [id(job)]);
  const preview = async (job, mode = 'auto', workers = [], expand = false) => {
    const params = [id(job), mode, '5000', expand, workers.map(worker => candidate(job, worker))];
    return { params, result: await rpc(owner, waveSql, [...params, null, null]) };
  };
  const send = (prep, key = randomUUID(), connection = db) => rpc(
    owner, waveSql, [...prep.params, prep.result.candidates, key], connection, 'send'
  );
  const issue = async (job, mode = 'auto', workers = [], expand = false) => {
    const prep = await preview(job, mode, workers, expand);
    assert.equal(prep.result.status, 'ready');
    return send(prep);
  };
  const bookings = async (job, worker) => (await db.query(
    'select count(*)::int as n from lamthem.match_bookings where job_id=$1 and ($2::uuid is null or worker_id=$2)',
    [id(job), worker ? id(worker) : null]
  )).rows[0].n;
  const assignments = async job => (await db.query(
    'select count(*)::int as n from lamthem.recruitment_assignments a join lamthem.invitations i on i.id=a.invitation_id where i.job_id=$1',
    [id(job)]
  )).rows[0].n;
  const add = async (job, when, people = 2, days = 1, offset = 0) => db.query(
    "select pg_temp.match_job($1, 'planned', array(select tstzrange(v,v + interval '4 hours') from generate_series(0,$4::int - 1) as n cross join lateral (select ((current_date + $2::int + n)::timestamp at time zone 'Asia/Ho_Chi_Minh') + interval '8 hours' + $5::int * interval '1 hour' as v) s), 'hourly',35000,'',109.193,true,$3)",
    [job, when, people, days, offset]
  );
  const observedLocks = [];
  const concurrent = async (start, lock = null, clients = connections.slice(0, 2)) => {
    const guard = connections.at(-1);
    if (lock) await guard.query('begin');
    if (lock) await guard.query(...lock);
    const started = performance.now();
    const work = Promise.all(start());
    let waiting = 0;
    try {
      if (lock) {
        const limit = performance.now() + 4000;
        do {
          const result = await db.query("select count(*)::int as n from pg_stat_activity where pid = any($1) and wait_event_type = 'Lock'",
            [clients.map(client => client.processID)]);
          waiting = result.rows[0].n;
          if (waiting < clients.length) await pause(10);
        } while (waiting < clients.length && performance.now() < limit);
      }
    } finally {
      if (lock) await guard.query('rollback');
    }
    const outcomes = await work;
    if (lock) {
      assert.equal(waiting, clients.length);
      observedLocks.push(waiting);
    }
    timings.concurrent.push(performance.now() - started);
    return outcomes.map(item => item.status).sort();
  };

  await db.query("begin; set local lamthem.match_fixture='enabled';");
  await db.query("select pg_temp.match_seed(30, ((current_date + 2)::timestamp at time zone 'Asia/Ho_Chi_Minh') + interval '16 hours'); commit;");

  await check('A — quatre invitations, deux affectations et fermeture', async () => {
    await add(970001, 10);
    const sent = await issue(970001);
    assert.deepEqual(sent.candidates, [1, 2, 3, 4].map(worker => candidate(970001, worker)));
    assert.equal(await bookings(970001), 0);
    assert.equal((await respond(1, await person(970001, 1))).status, 'accepted');
    assert.equal((await respond(2, await person(970001, 2))).status, 'accepted');
    const progress = await status(970001);
    assert.deepEqual([progress.state, progress.confirmed, progress.remaining, progress.pending], ['filled', 2, 0, 0]);
    assert.equal(progress.invitations.filter(item => item.state === 'closed').length, 2);
    assert.equal(await assignments(970001), 2);
  });
  await check('B — seuls les candidats choisis reçoivent une invitation', async () => {
    await add(970002, 11);
    assert.equal((await preview(970002, 'manual', [1, 5])).result.status, 'selection_changed');
    assert.equal((await status(970002)).invitations.length, 0);
    const prepared = await preview(970002, 'manual', [1, 3]);
    await db.query('update lamthem.worker_activities set active=false where worker_id=$1',[id(3)]);
    assert.equal((await send(prepared)).status, 'selection_changed');
    assert.equal((await status(970002)).invitations.length, 0);
    await db.query('update lamthem.worker_activities set active=true where worker_id=$1',[id(3)]);
    await issue(970002, 'manual', [1, 3]);
    assert.deepEqual((await status(970002)).invitations.map(item => item.candidate).sort(),
      [1, 3].map(worker => candidate(970002, worker)).sort());
  });
  await check('C — favoris et élargissement explicite', async () => {
    await add(970003, 12);
    assert.equal((await preview(970003, 'favorites', [2])).result.status, 'ready');
    assert.equal((await preview(970003, 'favorites', [2, 3])).result.status, 'selection_changed');
    assert.equal((await status(970003)).pending, 0);
    const sent = await issue(970003, 'favorites', [2, 3], true);
    assert.equal(sent.count, 2);
  });
  await check('D — place de vague réservée au nouveau', async () => {
    await add(970004, 13, 1);
    const sent = await issue(970004);
    assert.deepEqual(sent.candidates, [candidate(970004, 1), candidate(970004, 4)]);
    assert.equal((await db.query('select count(*)::int as n from lamthem.match_worker_status where worker_id=$1', [id(4)])).rows[0].n, 0);
  });
  await check('E — refus sans réservation ni pénalité', async () => {
    const before = await db.query('select * from lamthem.match_worker_status where worker_id=$1', [id(1)]);
    const slots = await db.query('select * from lamthem.schedule_rules where user_id=$1 order by day_key', [id(1)]);
    assert.equal((await respond(1, await person(970002, 1), false)).status, 'refused');
    assert.equal(await bookings(970002), 0);
    assert.equal((await status(970002)).refused, 1);
    assert.deepEqual((await db.query('select * from lamthem.match_worker_status where worker_id=$1', [id(1)])).rows, before.rows);
    assert.deepEqual((await db.query('select * from lamthem.schedule_rules where user_id=$1 order by day_key', [id(1)])).rows, slots.rows);
  });
  await check('F — deux connexions pour la dernière place', async () => {
    await add(970006, 14, 1);
    await issue(970006, 'manual', [1, 2]);
    const [first, second] = await Promise.all([person(970006, 1), person(970006, 2)]);
    assert.deepEqual(await concurrent(() => [respond(1, first, true, connections[0]), respond(2, second, true, connections[1])],
      ['select from lamthem.jobs where id=$1 for no key update',[id(970006)]]),
      ['accepted', 'full']);
    assert.equal(await bookings(970006), 1);
    assert.equal(await assignments(970006), 1);
  });
  await check('G — même travailleur, deux missions concurrentes', async () => {
    await add(970007, 15, 1);
    await add(970017, 15, 1, 1, 1);
    await issue(970007, 'manual', [1]);
    await issue(970017, 'manual', [1]);
    const [first, second] = await Promise.all([person(970007, 1), person(970017, 1)]);
    assert.deepEqual(await concurrent(() => [respond(1, first, true, connections[0]), respond(1, second, true, connections[1])],
      ['select from lamthem.profiles where user_id=$1 for no key update',[id(1)]]),
      ['accepted', 'slot_conflict']);
    assert.equal(await bookings(970007, 1) + await bookings(970017, 1), 1);
  });
  await check('H — acceptation répétée sur deux connexions', async () => {
    await add(970008, 16, 1);
    await issue(970008, 'manual', [1]);
    const invitation = await person(970008, 1);
    assert.deepEqual(await concurrent(() => [respond(1, invitation, true, connections[0]), respond(1, invitation, true, connections[1])],
      ['select from lamthem.jobs where id=$1 for no key update',[id(970008)]]),
      ['accepted', 'accepted']);
    assert.equal(await bookings(970008), 1);
    assert.equal(await assignments(970008), 1);
  });
  await check('I — envoi répété et clé incompatible', async () => {
    await add(970009, 17);
    const prep = await preview(970009);
    const key = randomUUID();
    const [first, second] = await Promise.all([send(prep, key, connections[0]), send(prep, key, connections[1])]);
    assert.deepEqual(first, second);
    assert.equal(first.count, 4);
    assert.equal((await status(970009)).pending, 4);
    await assert.rejects(rpc(owner, waveSql, [...prep.params.slice(0,2),'3000',false,[],prep.result.candidates,key]), { code: '40001' });
  });
  await check('J — invitations fermées ou expirées', async () => {
    assert.equal((await respond(3, await person(970001, 3))).status, 'full');
    await add(970010, 18, 1);
    await issue(970010, 'manual', [1]);
    await db.query("update lamthem.invitations set sent_at=clock_timestamp()-interval '2 minutes', expires_at=clock_timestamp()-interval '1 second' where job_id=$1", [id(970010)]);
    assert.equal((await respond(1, await person(970010, 1))).status, 'expired');
    assert.equal(await bookings(970010), 0);
  });
  await check('K — acceptation indivisible sur trois jours', async () => {
    await add(970011, 19, 1, 3);
    await issue(970011, 'manual', [1]);
    assert.equal((await respond(1, await person(970011, 1))).status, 'accepted');
    assert.equal(await bookings(970011, 1), 3);
    assert.equal(await assignments(970011), 1);
  });
  await check('L — conflit au milieu et zéro réservation partielle', async () => {
    await add(970012, 22, 1, 3);
    await add(970022, 23, 1, 1, 1);
    await issue(970012, 'manual', [1]);
    await issue(970022, 'manual', [1]);
    await respond(1, await person(970022, 1));
    assert.equal((await respond(1, await person(970012, 1))).status, 'slot_conflict');
    assert.equal(await bookings(970012, 1), 0);
    assert.equal(await assignments(970012), 0);
  });
  await check('M — exception datée modifiée après invitation', async () => {
    await add(970013, 25, 1);
    await issue(970013, 'manual', [1]);
    const date = (await db.query("select to_char(starts_at at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD') as day from lamthem.job_slots where job_id=$1",
      [id(970013)])).rows[0].day;
    await rpc(id(1), 'select public.lamthem_set_schedule($1,$2,null,$3) as data', [date, '[]']);
    assert.equal((await respond(1, await person(970013, 1))).status, 'ineligible');
    assert.equal(await bookings(970013), 0);
  });
  await check('N — recrutement partiel, 6 puis 2 et arrêt volontaire', async () => {
    await add(970014, 26, 3);
    assert.equal((await issue(970014)).count, 6);
    await respond(1, await person(970014, 1));
    await respond(2, await person(970014, 2));
    const progress = await status(970014);
    assert.deepEqual([progress.state, progress.confirmed, progress.remaining, progress.pending], ['recruiting',2,1,4]);
    assert.equal((await preview(970014)).result.status, 'wave_open');
    await db.query("update lamthem.invitations set sent_at=clock_timestamp()-interval '2 minutes', expires_at=clock_timestamp()-interval '1 second' where job_id=$1 and state='open'", [id(970014)]);
    const next = await issue(970014);
    assert.equal(next.count,2);
    assert.equal(next.candidates.some(item => progress.invitations.some(prior => prior.candidate === item)),false);
    await rpc(owner,'select public.lamthem_stop_recruitment($1,$2) as data',[id(970014)]);
    const stopped = await status(970014);
    assert.deepEqual([stopped.state,stopped.confirmed,stopped.remaining,stopped.pending],['stopped',2,1,0]);
    assert.equal(await bookings(970014),2);
  });
  await check('O — invitation appartenant à un autre compte', async () => {
    const invitation = await person(970011, 1);
    await assert.rejects(respond(2, invitation), { code:'42501' });
    await assert.rejects(rpc(id(2), inboxSql, [invitation]), { code:'42501' });
    await assert.rejects(actorQuery(db,id(2),responseSql,[id(1),invitation,true]), { code:'42501' });
    await assert.rejects(actorQuery(db,id(2),'select * from lamthem.invitations',[]), { code:'42501' });
    await assert.rejects(actorQuery(db,id(2),'delete from lamthem.match_bookings',[]), { code:'42501' });
    await assert.rejects(actorQuery(db,id(2),'delete from lamthem.recruitment_assignments',[]), { code:'42501' });
  });
  await check('P — données privées, adresses et notifications', async () => {
    await add(970016, 27, 1);
    await db.query("update lamthem.job_locations set address_snapshot='42 Adresse privée fictive',area='Vĩnh Hải' where job_id=$1", [id(970016)]);
    await db.query("update lamthem.jobs set notes='Appelez 0912345678 et rendez-vous au 42 Adresse privée fictive' where id=$1", [id(970016)]);
    await issue(970016, 'manual', [1]);
    const invitation = await person(970016, 1);
    const before = (await rpc(id(1), inboxSql, [invitation])).invitation;
    assert.equal(before.address, undefined);
    assert.equal(before.area, 'Vĩnh Hải');
    assert.doesNotMatch(JSON.stringify(before), /42 Adresse|0912345678|latitude|longitude/);
    await assert.rejects(rpc(outsider, progressSql, [id(970016)]), {code:'42501'});
    await assert.rejects(rpc(outsider, waveSql, [id(970016),'auto','5000',false,[],null,null]), {code:'42501'});
    await assert.rejects(rpc(outsider,'select public.lamthem_get_recruitment($1,$2) as data',[id(970016)]), {code:'P0002'});
    await respond(1, invitation);
    const after = (await rpc(id(1), inboxSql, [invitation])).invitation;
    assert.equal(after.address, '42 Adresse privée fictive');
    const notifications = 'select public.lamthem_invitation_notifications($1) as data';
    assert.ok((await rpc(owner, notifications)).notifications.some(item => item.job === id(970016) && item.kind === 'filled'));
    assert.ok((await rpc(id(1), notifications)).notifications.some(item => item.invitation === invitation && item.kind === 'accepted'));
    assert.deepEqual((await rpc(outsider, notifications)).notifications, []);
  });
  await check('Q — calendrier privé et créneaux réservés', async () => {
    const dates = (await db.query("select to_char(min(starts_at) at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD') as lo,to_char(max(starts_at) at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD') as hi from lamthem.job_slots where job_id=$1",
      [id(970011)])).rows[0];
    const calendar = 'select public.lamthem_invitation_calendar($1,$2,$3) as data';
    const response = await rpc(id(1), calendar, [dates.lo, dates.hi]);
    assert.equal(response.bookings.length, 3);
    assert.equal(new Set(response.bookings.map(booking => booking.day)).size,3);
    assert.deepEqual((await rpc(id(2), calendar, [dates.lo, dates.hi])).bookings, []);
  });
  await check('R/S — nouvelle connexion SQL et relecture après réponse ignorée', async () => {
    await add(970018, 28, 1);
    await issue(970018, 'manual', [1]);
    const invitation = await person(970018, 1);
    await respond(1, invitation, true, connections[0]);
    const actual = await rpc(id(1), inboxSql, [invitation], connections[1]);
    assert.equal(actual.invitation.state, 'accepted');
    assert.equal(await bookings(970018), 1);
  });
  await check('U — modification concurrente d’un tarif confirmé', async () => {
    await add(970021, 29, 1);
    await issue(970021, 'manual', [1]);
    const invitation = await person(970021, 1);
    const old = (await rpc(id(1), inboxSql, [invitation])).invitation;
    const save = 'select public.lamthem_save_recruitment($1,$2,$3,$4,$5,$6) as data';
    const outcomes = await Promise.allSettled([
      rpc(owner, save, [id(970021),1,randomUUID(),JSON.stringify({ pay_vnd_per_person: 1 }),true], connections[0]),
      respond(1, invitation, true, connections[1]),
    ]);
    assert.equal(outcomes[0].status,'rejected');
    assert.equal(outcomes[0].reason.code,'40001');
    assert.equal(outcomes[1].value.status,'accepted');
    assert.equal((await rpc(id(1), inboxSql, [invitation])).invitation.pay_vnd,old.pay_vnd);
    assert.equal(await bookings(970021),1);
  });
  await check('Charge concurrente — dix réponses pour cinq places', async () => {
    await add(970023, 30, 5);
    assert.equal((await issue(970023)).count,10);
    const received = (await db.query('select worker_id,id from lamthem.invitations where job_id=$1 order by id', [id(970023)])).rows;
    const answers = await concurrent(() => received.map((item, index) =>
      rpc(item.worker_id, responseSql, [item.id,true], connections[index], 'accept')),
    ['select from lamthem.jobs where id=$1 for no key update',[id(970023)]],connections.slice(0,10));
    assert.deepEqual(answers, [...Array(5).fill('accepted'), ...Array(5).fill('full')]);
    assert.equal(await assignments(970023),5);
    assert.equal(await bookings(970023),5);
    assert.equal((await status(970023)).pending,0);
  });
  const metrics = Object.fromEntries(Object.entries(timings).map(([kind,samples]) => {
    if (!samples.length) return [kind,null];
    samples.sort((a,b) => a-b);
    return [kind,{ count:samples.length,min_ms:samples[0],median_ms:samples[Math.floor(samples.length/2)],max_ms:samples.at(-1) }];
  }));
  for (const connection of [db,...connections]) connection.off('notice', logPlan);
  return { results, metrics, nestedPlans, observedLocks };
}
