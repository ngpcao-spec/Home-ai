import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const id = number => '00000000-0000-4000-8000-' + String(number).padStart(12, '0');
const requester = id(900001);
const thirdParty = id(900002);
const firstWorker = id(1);
const otherWorker = id(2);
const origin = km => [0, km * 180 / (Math.PI * 6371)];

async function as(client, role, actor, query, params, timings) {
  await client.query('begin');
  try {
    await client.query('set local role ' + role);
    if (actor) await client.query("select set_config('request.jwt.claim.sub',$1,true)", [actor]);
    const started = performance.now();
    const result = await client.query(query, params);
    timings?.push(performance.now() - started);
    await client.query('commit');
    return result.rows[0]?.value;
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

export async function verifyDepartureEta({ db, open }) {
  await db.query(await readFile(new URL('./fixtures/lamthem_phase6_matching.sql', import.meta.url), 'utf8'));
  await db.query("begin; set local lamthem.match_fixture='enabled'; select pg_temp.match_seed(30,clock_timestamp()); commit;");
  await db.query("insert into lamthem.departure_route_usage values ('2026-01-01',1000)");
  let number = 995000;
  const metrics = { departure: [], estimate: [], requester: [] };
  const passes = [];
  const pass = name => { passes.push(name); console.log('OK ' + name); };

  async function seed({ workers = [firstWorker], location = true, departed = true, age = 0, days = 1 } = {}) {
    const n = ++number;
    const job = id(n);
    const wave = randomUUID();
    await db.query(`select pg_temp.match_job($1,'planned',array(select tstzrange(
      current_timestamp+d*interval '1 day',current_timestamp+d*interval '1 day'+interval '1 hour')
      from generate_series(0,$2::int-1) d),'hourly',35000,'',109.193,$3,$4)`, [n,days,location,workers.length]);
    await db.query('update lamthem.match_job_locations set latitude=0,longitude=0 where job_id=$1',[job]);
    await db.query('insert into lamthem.invitation_recruitments(job_id,job_revision,terms) values($1,1,lamthem.invitation_terms($1))',[job]);
    await db.query("insert into lamthem.invitation_waves values($1,$2,'\\x01','{}')",[job,wave]);
    const invitations = [];
    for (const worker of workers) {
      const invitation = randomUUID();
      await db.query(`insert into lamthem.invitations(id,job_id,wave_key,worker_id,radius,distance_m,state,sent_at,expires_at,decided_at)
        values($1,$2,$3,$4,'5000',1200,'accepted',now()-interval '20 minutes',now()-interval '9 minutes',now()-interval '10 minutes')`,
      [invitation,job,wave,worker]);
      await db.query(`insert into lamthem.recruitment_assignments(invitation_id,confirmed_at,departed_at)
        values($1,now()-interval '10 minutes',case when $2::boolean then now()-make_interval(mins=>$3) end)`,
      [invitation,departed,age]);
      invitations.push(invitation);
    }
    return { job, invitations };
  }

  const estimate = (client, actor, invitation, point, owner = actor) => as(client, 'authenticated', actor,
    'select public.lamthem_estimate_departure_eta($1,$2,$3,$4) as value', [owner,invitation,...point], metrics.estimate);
  const progress = (client, job, actor = requester) => as(client, 'authenticated', actor,
    'select public.lamthem_mission_recruitment_progress($1,$2) as value', [actor,job], metrics.requester);
  const action = (client, actor, invitation, actionName) => as(client, 'authenticated', actor,
    'select public.lamthem_mission_action($1,$2,$3) as value', [actor,invitation,actionName], metrics.departure);
  const assignment = async invitation => (await db.query(`select departed_at,departure_eta_state,departure_eta_minutes,
    departure_eta_at,departure_eta_coefficient,departure_eta_speed_kmh from lamthem.recruitment_assignments where invitation_id=$1`,
    [invitation])).rows[0];
  const clientA = await open();
  const clientB = await open();

  const reference = new Map([[0,0],[0.01,1],[1,3],[2,6],[3,9],[4,12],[5,16],[8,25],[10,31],[15,47]]);
  for (const [km, minutes] of reference) {
    const { invitations: [invitation] } = await seed();
    assert.deepEqual(await estimate(clientA, firstWorker, invitation, origin(km)), { owner: firstWorker, status: 'estimated' });
    const saved = await assignment(invitation);
    assert.equal(saved.departure_eta_minutes, minutes);
    assert.equal(saved.departure_eta_at.getTime() - saved.departed_at.getTime(), minutes * 60000);
    assert.equal(Number(saved.departure_eta_coefficient), 1.3);
    assert.equal(Number(saved.departure_eta_speed_kmh), 25);
  }
  pass('10 distances de référence, zéro et minimum d’une minute compris');

  for (const [point, location] of [[[null,null],true],[[91,0],true],[[0,181],true],
    [['NaN',0],true],[[0,'Infinity'],true],[[0,0],false]]) {
    const { invitations: [invitation] } = await seed({ location });
    assert.equal((await estimate(clientA, firstWorker, invitation, point)).status, 'unavailable');
    assert.equal((await estimate(clientB, firstWorker, invitation, origin(3))).status, 'unavailable');
    const saved = await assignment(invitation);
    assert.equal(saved.departure_eta_minutes, null);
    assert.ok(saved.departed_at);
  }
  pass('Refus GPS, coordonnées non finies ou hors limites et destination absente');

  const { invitations: [absent] } = await seed({ departed: false });
  const { invitations: [expired] } = await seed({ age: 3 });
  assert.equal((await estimate(clientA, firstWorker, absent, origin(1))).status, 'not_available');
  assert.equal((await estimate(clientA, firstWorker, expired, origin(1))).status, 'not_available');
  await db.query('update lamthem.recruitment_assignments set arrived_at=now() where invitation_id=$1',[expired]);
  assert.equal((await estimate(clientA, firstWorker, expired, origin(1))).status, 'not_available');
  pass('Calcul uniquement après départ récent et avant arrivée');

  const trip = await seed({ workers: [firstWorker, otherWorker], departed: false, days: 2 });
  const [one, two] = trip.invitations;
  const liveBefore = (await db.query('select * from lamthem.live_availability where user_id=$1',[firstWorker])).rows;
  for (const worker of [firstWorker, otherWorker]) {
    await db.query('insert into lamthem.match_bookings select $1,job_id,starts_at,ends_at from lamthem.job_slots where job_id=$2',
      [worker,trip.job]);
  }
  const depart = await Promise.all([action(clientA,firstWorker,one,'depart'), action(clientB,firstWorker,one,'depart')]);
  assert.deepEqual(depart.map(row => row.status).sort(), ['already_recorded','recorded']);
  const results = await Promise.all([estimate(clientA,firstWorker,one,origin(5)),estimate(clientB,firstWorker,one,origin(8))]);
  assert.ok(results.every(row => row.status === 'estimated'));
  const saved = await assignment(one);
  assert.ok([16,25].includes(saved.departure_eta_minutes));
  assert.equal((await estimate(clientB,firstWorker,one,origin(15))).status, 'estimated');
  assert.deepEqual(await assignment(one),saved);
  assert.equal((await assignment(two)).departure_eta_state,null);
  assert.equal((await db.query("select count(*)::int as n from lamthem.invitation_events where invitation_id=$1 and kind='worker_departed'",
    [one])).rows[0].n,1);
  assert.equal((await db.query("select count(*)::int as n from lamthem.match_bookings where job_id=$1",[trip.job])).rows[0].n,4);

  assert.deepEqual((await db.query('select * from lamthem.live_availability where user_id=$1',[firstWorker])).rows,liveBefore);
  const details = await progress(clientA,trip.job);
  const publicEstimate = details.invitations.find(row => row.id === one).mission.departure_eta;
  assert.deepEqual(publicEstimate, { state: 'estimated', minutes: saved.departure_eta_minutes, arrives_at: publicEstimate.arrives_at });
  assert.equal(Date.parse(publicEstimate.arrives_at), saved.departure_eta_at.getTime());
  assert.deepEqual((await progress(clientB,trip.job)).invitations.find(row => row.id === one).mission.departure_eta,publicEstimate);
  assert.equal(details.invitations.find(row => row.id === two).mission.departure_eta,null);
  assert.doesNotMatch(JSON.stringify(details), /latitude|longitude|departure_eta_coefficient|departure_eta_speed_kmh/);
  pass('Deux connexions concurrentes, aucun recalcul ou notification doublée, deux travailleurs et deux journées');

  await assert.rejects(estimate(clientA,requester,one,origin(2)), { code:'42501' });
  await assert.rejects(estimate(clientA,otherWorker,one,origin(2)), { code:'42501' });
  await assert.rejects(estimate(clientA,otherWorker,one,origin(2),firstWorker), { code:'42501' });
  await assert.rejects(progress(clientA,trip.job,thirdParty), { code:'42501' });
  await assert.rejects(as(clientA,'anon',null,'select public.lamthem_estimate_departure_eta($1,$2,0,0)',[firstWorker,one]),
    { code:'42501' });
  for (const table of ['departure_eta_settings','recruitment_assignments']) {
    await assert.rejects(as(clientA,'authenticated',firstWorker,'select * from lamthem.' + table), { code:'42501' });
  }
  await assert.rejects(as(clientA,'service_role',null,'select public.lamthem_google_departure_available(1000)'), { code:'42501' });
  assert.equal((await db.query('select sum(attempts)::int as n from lamthem.departure_route_usage')).rows[0].n,1000);
  pass('Isolation des comptes, refus direct des accès privés et quota historique sans nouvelles écritures');

  for (const [coefficient,speed] of [[-1,25],[0,25],[10,25],[1.3,0],[1.3,-10],[1.3,250],['NaN',25],[1.3,'Infinity']]) {
    await assert.rejects(db.query('update lamthem.departure_eta_settings set coefficient=$1,speed_kmh=$2',[coefficient,speed]),
      { code:'23514' });
  }
  await db.query('update lamthem.departure_eta_settings set coefficient=1.5,speed_kmh=30');
  const { invitations: [updated] } = await seed();
  assert.equal((await estimate(clientA,firstWorker,updated,origin(5))).status,'estimated');
  const changed = await assignment(updated);
  assert.equal(changed.departure_eta_minutes,15);
  assert.equal(Number(changed.departure_eta_coefficient),1.5);
  assert.equal(Number(changed.departure_eta_speed_kmh),30);
  assert.deepEqual(await assignment(one),saved);
  await db.query('update lamthem.departure_eta_settings set coefficient=default,speed_kmh=default');
  pass('Paramètres invalides refusés, changement appliqué à la prochaine estimation uniquement');

  const { invitations: [long] } = await seed();
  await estimate(clientA,firstWorker,long,origin(15000));
  const vietnamDays = (await db.query(`select (departure_eta_at at time zone 'Asia/Ho_Chi_Minh')::date
    - (departed_at at time zone 'Asia/Ho_Chi_Minh')::date as day_change
    from lamthem.recruitment_assignments where invitation_id=$1`,[long])).rows[0].day_change;
  assert.ok(vietnamDays > 0);
  pass('Heure d’arrivée enregistrée après minuit au Vietnam');

  const calculation = await db.query(`explain (analyze,format json)
    select sum(round(lamthem.departure_distance_km(12.244+i/1000000.0,109.19,12.245,109.195)::numeric * 1.3 / 25 * 60))
    from generate_series(1,10000) i`);
  const sqlMs = calculation.rows[0]['QUERY PLAN'][0]['Execution Time'];
  return { passes, calculations: 10000, calculationSqlMs: sqlMs, measurements: metrics };
}
