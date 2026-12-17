import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const id = number => '00000000-0000-4000-8000-' + String(number).padStart(12, '0');
const requester = id(900001);
const otherRequester = id(900002);
const worker = id(1);
const otherWorker = id(2);

async function scoped(client, role, sql, params, settings = []) {
  await client.query('begin');
  try {
    await client.query('set local role ' + role);
    for (const [name, value] of settings) await client.query('select set_config($1,$2,true)', [name, value]);
    const result = await client.query(sql, params);
    await client.query('commit');
    return result.rows[0]?.result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

export async function verifyGoogleDeparture({ db, open }) {
  await db.query(await readFile(new URL('./fixtures/lamthem_phase6_matching.sql', import.meta.url), 'utf8'));
  await db.query("begin; set local lamthem.match_fixture='enabled'; select pg_temp.match_seed(30,clock_timestamp()); commit;");
  let jobNumber = 995000;
  async function seed({ member = worker, hasLocation = true, minutesAgo = 0, departed = true } = {}) {
    const index = ++jobNumber;
    const job = id(index);
    const invitation = randomUUID();
    const wave = randomUUID();
    await db.query(`select pg_temp.match_job($1,'planned',array[tstzrange(now(),now()+interval '1 hour')],
      'hourly',35000,'',109.193,$2,1)`, [index, hasLocation]);
    await db.query('insert into lamthem.invitation_recruitments(job_id,job_revision,terms) values($1,1,lamthem.invitation_terms($1))', [job]);
    await db.query("insert into lamthem.invitation_waves values($1,$2,'\\x01','{}')", [job, wave]);
    await db.query(`insert into lamthem.invitations(id,job_id,wave_key,worker_id,radius,distance_m,state,sent_at,expires_at,decided_at)
      values($1,$2,$3,$4,'5000',1200,'accepted',now()-interval '20 minutes',now()-interval '9 minutes',now()-interval '10 minutes')`,
    [invitation, job, wave, member]);
    await db.query(`insert into lamthem.recruitment_assignments(invitation_id,confirmed_at,departed_at)
      values($1,now()-interval '10 minutes',case when $2::boolean then now()-make_interval(mins=>$3) end)`,
    [invitation, departed, minutesAgo]);
    return { job, invitation, member };
  }

  const available = cap => scoped(db, 'service_role', 'select public.lamthem_google_departure_available($1) as result', [cap]);
  const claim = (client, offer, cap, actor = offer.member) => scoped(client, 'service_role',
    'select public.lamthem_claim_google_departure_estimate($1,$2,$3) as result', [actor, offer.invitation, cap]);
  const finish = (offer, computed) => scoped(db, 'service_role',
    'select public.lamthem_finish_google_departure_estimate($1,$2,$3) as result', [offer.member, offer.invitation, computed]);
  const todayMonth = "date_trunc('month',now() at time zone 'Asia/Ho_Chi_Minh')::date";
  const count = async () => (await db.query('select attempts from lamthem.departure_route_usage where month_start=' + todayMonth)).rows[0]?.attempts ?? 0;
  const initial = await seed();
  const connectionA = await open();
  const connectionB = await open();

  // A prior month's ceiling cannot affect the first claim of the current month.
  await db.query("insert into lamthem.departure_route_usage values((" + todayMonth + " - interval '1 month')::date,1000)");
  assert.equal(await available(1), true);
  const sameOffer = await Promise.all([claim(connectionA, initial, 10), claim(connectionB, initial, 10)]);
  assert.equal(sameOffer.filter(Boolean).length, 1);
  assert.deepEqual(Object.keys(sameOffer.find(Boolean)).sort(), ['latitude', 'longitude']);
  assert.equal(await count(), 1);
  const target = await finish(initial, true);
  assert.equal(target.job, initial.job);
  assert.deepEqual(Object.keys(target).sort(), ['departed_at', 'job']);
  assert.equal(await finish(initial, true), null);
  assert.equal(await available(1), false);
  console.log('OK — un départ simultané, un seul débit et aucune donnée Google enregistrée');

  const expired = await seed({ minutesAgo: 4 });
  const missing = await seed({ hasLocation: false });
  const notDeparted = await seed({ departed: false });
  for (const offer of [expired, missing, notDeparted]) assert.equal(await claim(db, offer, 10), null);
  assert.equal(await claim(db, initial, 1000, otherWorker), null);
  assert.equal(await claim(db, await seed(), 0), null);
  assert.equal(await count(), 1);
  console.log('OK — expiration, destination manquante, départ absent, autre travailleur et plafond nul');

  const rivalOne = await seed();
  const rivalTwo = await seed({ member: otherWorker });
  const lastCalls = await Promise.all([claim(connectionA, rivalOne, 2), claim(connectionB, rivalTwo, 2)]);
  assert.equal(lastCalls.filter(Boolean).length, 1);
  const accepted = lastCalls[0] ? rivalOne : rivalTwo;
  const rejected = lastCalls[0] ? rivalTwo : rivalOne;
  assert.equal(await count(), 2);
  assert.equal(await available(2), false);
  assert.equal(await finish(accepted, false), null);
  assert.equal(await claim(db, accepted, 10), null);
  assert.equal((await db.query("select google_estimate_state from lamthem.recruitment_assignments where invitation_id=$1",
    [rejected.invitation])).rows[0].google_estimate_state, null);
  console.log('OK — dernière unité du mois atomique, échec fournisseur sans reprise');

  const arrived = await seed();
  assert.ok(await claim(db, arrived, 3));
  await db.query('update lamthem.recruitment_assignments set arrived_at=clock_timestamp() where invitation_id=$1', [arrived.invitation]);
  assert.equal(await finish(arrived, true), null);
  assert.equal(await count(), 3);
  const rows = await db.query(`select invitation_id,google_estimate_state,estimate_seconds
    from lamthem.recruitment_assignments where invitation_id=any($1)`, [[initial.invitation, accepted.invitation, arrived.invitation]]);
  assert.ok(rows.rows.every(row => row.estimate_seconds === null));
  assert.equal(rows.rows.find(row => row.invitation_id === initial.invitation).google_estimate_state, 'computed');
  assert.equal(rows.rows.find(row => row.invitation_id === accepted.invitation).google_estimate_state, 'unavailable');
  assert.equal(rows.rows.find(row => row.invitation_id === arrived.invitation).google_estimate_state, 'unavailable');
  console.log('OK — arrivée pendant le calcul, historique des missions sans distance, durée ni heure estimée');

  await assert.rejects(scoped(db, 'authenticated', 'select public.lamthem_google_departure_available(1000)'), { code: '42501' });
  await assert.rejects(scoped(db, 'anon', 'select public.lamthem_google_departure_available(1000)'), { code: '42501' });
  await assert.rejects(scoped(db, 'service_role', 'select public.lamthem_record_departure_estimate($1,$2,720)',
    [worker, initial.invitation]), { code: '42501' });
  await assert.rejects(scoped(db, 'authenticated', 'select * from lamthem.departure_route_usage'), { code: '42501' });

  const topic = 'lamthem-departure:' + initial.job;
  // Realtime also authorizes joins with a synthetic row. This fixture only tests its access policy.
  await db.query("insert into realtime.messages(topic,extension) values($1,'broadcast'),('home-ai-unrelated','broadcast')", [topic]);
  const channelsAs = (actor, channel, anonymous = false) => scoped(db, 'authenticated',
    'select array(select topic from realtime.messages order by topic) as result', [],
    [['request.jwt.claim.sub', actor], ['request.jwt.claims', JSON.stringify({ is_anonymous: anonymous })], ['realtime.topic', channel]]);
  assert.deepEqual(await channelsAs(requester, topic), [topic]);
  assert.deepEqual(await channelsAs(otherRequester, topic), []);
  assert.deepEqual(await channelsAs(worker, topic), []);
  assert.deepEqual(await channelsAs(requester, topic, true), []);
  assert.deepEqual(await channelsAs(requester, 'home-ai-unrelated'), []);
  await assert.rejects(scoped(db, 'authenticated', "insert into realtime.messages(topic,extension) values($1,'broadcast')",
    [topic], [['request.jwt.claim.sub', requester], ['realtime.topic', topic]]), { code: '42501' });
  console.log('OK — canal privé réservé au demandeur, refus d’envoi et isolation du compteur');
}
