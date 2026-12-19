import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const id = number => '00000000-0000-4000-8000-' + String(number).padStart(12, '0');
const worker = id(28);
const requester = id(900001);
const job = id(910002);

export async function seedWorkerRegistration(db) {
  await db.query(await readFile(new URL('./fixtures/lamthem_phase6_matching.sql', import.meta.url), 'utf8'));
  await db.query('begin');
  await db.query("select set_config('lamthem.match_fixture', 'enabled', true)");
  await db.query('select pg_temp.match_seed(30, now())');
  await db.query('delete from lamthem.worker_activities where worker_id = $1', [worker]);
  await db.query('delete from lamthem.schedule_rules where user_id = $1', [worker]);
  const { rows: [{ weekday, blocked }] } = await db.query(
    "select extract(isodow from starts_at at time zone 'Asia/Ho_Chi_Minh')::text as weekday, "
      + "to_char(starts_at at time zone 'Asia/Ho_Chi_Minh' + interval '3 days','YYYY-MM-DD') as blocked "
      + 'from lamthem.job_slots where job_id = $1', [job]);
  await db.query("insert into lamthem.schedule_rules values ($1, $2, '[]'::jsonb)", [worker, blocked]);
  await db.query('commit');
  return { weekday, blocked };
}

export async function verifyWorkerRegistration(db, open, { weekday, blocked }) {
  const reading = 'select public.lamthem_get_worker_registration($1) as registration';
  const saving = 'select public.lamthem_save_worker_registration($1, $2::jsonb) as registration';
  const session = await open();
  const setupSession = async (actor, anonymous = false) => {
    await session.query('reset role');
    await session.query('set role authenticated');
    await session.query("select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claims',$2,false)",
      [actor, JSON.stringify({ sub: actor, role: 'authenticated', is_anonymous: anonymous })]);
  };
  const snapshot = async () => (await session.query(reading, [worker])).rows[0].registration;
  const save = async changes => (await session.query(saving, [worker, JSON.stringify(changes)])).rows[0].registration;
  const homeExtra = async () => (await db.query('select '
    + '(select jsonb_agg(to_jsonb(b)) from lamthem.match_bookings b where worker_id = $1) as bookings, '
    + '(select count(*)::integer from lamthem.live_availability where user_id = $1) as ready', [worker])).rows[0];
  const eligible = async () => (await db.query(
    "select pg_temp.match_has(lamthem.match_snapshot($1,$2,'5000','manual',false,now()),910002,28) as found", [requester, job],
  )).rows[0].found;

  try {
    const privileges = await db.query("select has_function_privilege('anon', 'public.lamthem_get_worker_registration(uuid)', 'execute') "
      + "or has_function_privilege('anon','public.lamthem_save_worker_registration(uuid,jsonb)','execute') as anon_access");
    assert.equal(privileges.rows[0].anon_access, false);
    await setupSession(requester);
    await assert.rejects(session.query(reading, [worker]), { code: '42501' });
    await assert.rejects(session.query(saving, [worker, '{}']), { code: '42501' });
    await setupSession(worker, true);
    await assert.rejects(session.query(reading, [worker]), { code: '42501' });
    await assert.rejects(save({}), { code: '42501' });
    await setupSession(worker);

    const before = await snapshot();
    const operationsBefore = await homeExtra();
    assert.deepEqual(before.activities, []);
    assert.equal(before.radius_m, 5000);
    assert.equal(before.label, null);
    assert.deepEqual(before.rules, { [blocked]: [] });
    assert.ok(before.catalogue.length > 6 && before.suggestions.defaults.length > 0);
    assert.equal((await db.query('select count(*)::integer as total from lamthem.worker_activities where worker_id=$1', [worker])).rows[0].total, 0);
    assert.equal(await eligible(), false);
    const active = (code, min) => ({ activity_id: before.catalogue.find(item => item.code === code).id, active: true, min_hourly_vnd: min });
    const activities = [active('restaurant_service', '35000'), active('home_cleaning', null)];
    const morning = { start: '07:00', end: '12:00' };
    const custom = { start: '14:15', end: '16:30' };
    const alternate = weekday === '2' ? '4' : '2';
    const changes = {
      activities: { revision: before.revision, values: activities },
      radius: { before: 5000, value: 10000 },
      reference: { before: null, label: 'Địa chỉ thử nghiệm', latitude: 12.244, longitude: 109.193 },
      week: { [weekday]: { before: [], slots: [morning, custom] }, [alternate]: { before: [], slots: [custom] } },
    };
    const started = performance.now();
    assert.deepEqual(await save(changes), { owner: worker });
    const roundTripMs = performance.now() - started;
    const after = await snapshot();
    assert.deepEqual(new Map(after.activities.map(row => [row.activity_id, row])),
      new Map(activities.map(row => [row.activity_id, row])));
    assert.equal(after.radius_m, 10000);
    assert.equal(after.label, 'Địa chỉ thử nghiệm');
    assert.deepEqual(after.rules, { [weekday]: [morning, custom], [alternate]: [custom], [blocked]: [] });
    assert.ok(operationsBefore.bookings.length > 0, 'The fixture must include a booking');
    assert.deepEqual(await homeExtra(), operationsBefore);
    assert.equal(await eligible(), true);
    assert.equal(Object.hasOwn(after, 'latitude'), false);
    assert.equal(Object.hasOwn(after, 'longitude'), false);
    await save(changes);
    assert.deepEqual(await snapshot(), after);

    await assert.rejects(save({
      activities: { revision: after.revision, values: activities.map(row => ({ ...row, min_hourly_vnd: '80000' })) },
      radius: { before: 10000, value: 3000 },
      week: { [weekday]: { before: [], slots: [morning] } },
    }), { code: '40001' });
    assert.deepEqual(await snapshot(), after, 'Partially written preferences must roll back');
    await assert.rejects(save({ week: { [blocked]: { before: [], slots: [morning] } } }), { code: '22023' });
    assert.deepEqual(await snapshot(), after);
    assert.deepEqual(await homeExtra(), operationsBefore);

    // Update through the independent account editors and immediately read the same preferences through onboarding.
    await session.query('update lamthem.profiles set radius_m = 3000 where user_id = $1', [worker]);
    await session.query('select public.lamthem_set_match_reference($1,$2,12.244,109.194)', [worker, 'Địa chỉ đã đổi']);
    await session.query('select public.lamthem_set_schedule($1,$2,$3::jsonb,$4::jsonb)',
      [worker, alternate, JSON.stringify([custom]), JSON.stringify([morning])]);
    await session.query('select public.lamthem_save_worker_activities($1,$2,$3::jsonb)',
      [worker, after.revision, JSON.stringify([active('restaurant_service', null), active('home_cleaning', '40000')])]);
    const updated = await snapshot();
    assert.equal(updated.radius_m, 3000);
    assert.equal(updated.label, 'Địa chỉ đã đổi');
    assert.deepEqual(updated.rules[alternate], [morning]);
    assert.deepEqual(updated.rules[blocked], []);
    assert.equal(updated.activities.find(row => row.activity_id === activities[1].activity_id).min_hourly_vnd, '40000');
    assert.deepEqual(await homeExtra(), operationsBefore);
    return { signedInOnly: true, isolatesUsers: true, firstRegistration: true, countryWeekday: weekday,
      salaryOptional: true, distinctWeekdays: true, noPrivateCoordinatesReturned: true, atomic: true, retrySafe: true,
      existingMatching: true, scheduledExceptionPreserved: true, bookingsPreserved: true, readinessUnchanged: true,
      accountSettingsShared: true, confirmationRoundTripMs: Math.round(roundTripMs * 100) / 100 };
  } finally {
    await session.end();
  }
}
