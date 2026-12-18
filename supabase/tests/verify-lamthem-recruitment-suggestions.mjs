import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { shiftDays, todayInVietnam } from '../../lamthem/src/domain/calendar.js';
import { contact, rpc, users } from './verify-lamthem-phase14.mjs';

const initial = ['restaurant_service', 'barista', 'kitchen_help', 'home_cleaning', 'loading', 'sales'];

export async function verifyRecruitmentSuggestions(db, open) {
  const { requester, other, supervisor, home, observer } = users;
  for (const user of [requester, other, supervisor, home, observer]) {
    await db.query("insert into auth.users values($1,$2,'{}','{}')", [user.id, user.id + '@example.invalid']);
    await db.query('insert into auth.sessions(id,user_id) values($1,$2)', [user.session, user.id]);
    await db.query("insert into lamthem.profiles(user_id,display_name,city,area) values($1,$2,'Nha Trang','Lộc Thọ')", [user.id, user.name]);
  }
  await db.query("select lamthem.admin_set_membership($1,$1,'supervisor',true,'Recette isolée')", [supervisor.id]);
  await db.query("select lamthem.admin_set_membership($1,$2,'observer',true,'Recette isolée')", [supervisor.id, observer.id]);

  const read = (user = requester, connection = db) => rpc(connection, user, 'lamthem_recruitment_suggestions', [user.id]);
  const defaults = await read();
  assert.deepEqual(defaults.defaults, initial);
  assert.deepEqual(defaults.popular, []);
  for (const list of [defaults.habits, defaults.rates, defaults.locations, defaults.criteria]) assert.deepEqual(list, []);

  const win = { start: '07:00', end: '09:00' };
  const evening = { start: '18:00', end: '22:00' };
  const nowDay = todayInVietnam();
  async function seed(code, { who = requester, address = 'Đường thử, Nha Trang', amount = 35000, requirements = '',
    window = win, days = 1, age = 0, confirm = true } = {}) {
    const id = randomUUID();
    const input = {
      description: 'Recette isolée', activity_code: code, headcount: 1, timing: 'planned', selection_mode: 'manual',
      slots: Array.from({ length: days }, (_, offset) => ({ ...window, day: shiftDays(nowDay, 2 + offset) })),
      address, area: '', address_alias: address, pay_type: 'hourly', pay_vnd_per_person: String(amount),
      requirements, notes: '', duration_hint_minutes: null,
    };
    await rpc(db, who, 'lamthem_save_recruitment', [who.id, id, 0, randomUUID(), input, confirm]);
    if (age) await db.query('update lamthem.jobs set updated_at=now()-make_interval(days=>$2) where id=$1', [id, age]);
    return id;
  }

  // Repeating one time range on many days does not multiply the number of requests.
  await seed('restaurant_service', { window: evening, days: 6 });
  await seed('kitchen_help', { who: other, window: evening, days: 5, amount: 41000, requirements: 'Thông tin riêng' });
  await seed('kitchen_help', { requirements: 'Có kinh nghiệm' });
  await seed('kitchen_help', { amount: 36000, requirements: 'Có kinh nghiệm' });
  await seed('home_cleaning', { who: other });
  await seed('home_cleaning', { who: other });
  await seed('barista', { who: other, address: 'Địa chỉ thử, Đà Nẵng' });
  await seed('sales', { age: 31 });
  await seed('loading', { confirm: false });
  const recipe = await seed('loading', { amount: 99999, requirements: 'Dữ liệu thử' });
  await db.query('insert into lamthem.review_recipe_jobs(job_id) values($1)', [recipe]);
  const paymentRecipe = await seed('sales', { amount: 88888 });
  await db.query('insert into lamthem.payment_recipe_jobs(job_id) values($1)', [paymentRecipe]);

  // A GPS point counts only inside the official boundary when one is configured.
  const inside = await seed('dishwashing', { address: 'Địa chỉ không ghi thành phố' });
  const outside = await seed('barista', { address: 'Nha Trang' });
  await db.query("insert into lamthem.match_zones values('nha_trang',array['((109,12),(109.5,12),(109.5,12.5),(109,12.5))'::polygon])");
  await db.query('insert into lamthem.match_job_locations(job_id,job_revision,latitude,longitude) values($1,1,12.25,109.25),($2,1,16,108)', [inside,outside]);

  const cacheTime = async () => (await db.query(
    'select refreshed_at::text as value from lamthem.recruitment_suggestion_cache'
  )).rows[0].value;
  const expire = () => db.query("update lamthem.recruitment_suggestion_cache set refreshed_at=now()-interval '31 minutes'");
  const staleBeforeLock = await cacheTime();
  const lock = await open();
  await lock.query("begin; select pg_advisory_xact_lock(hashtextextended('lamthem-recruitment-suggestions',0))");
  try {
    await expire();
    const cacheWhenLocked = await cacheTime();
    assert.deepEqual((await read()).popular, []);
    assert.notEqual(staleBeforeLock, cacheWhenLocked);
    assert.equal(await cacheTime(), cacheWhenLocked);
  } finally {
    await lock.query('rollback');
  }

  const startCold = performance.now();
  const owner = await read();
  const coldMs = Math.round((performance.now() - startCold) * 100) / 100;
  const afterRefresh = await cacheTime();
  const startWarm = performance.now();
  const secondary = await read(other);
  const warmMs = Math.round((performance.now() - startWarm) * 100) / 100;
  assert.equal(await cacheTime(), afterRefresh);
  assert.deepEqual(owner.popular, ['kitchen_help', 'home_cleaning', 'dishwashing', 'restaurant_service']);
  assert.deepEqual(secondary.popular, owner.popular);
  assert.deepEqual(owner.hours.kitchen_help, [win, evening]);
  assert.deepEqual(owner.habits, ['kitchen_help']);
  assert.deepEqual(owner.usual_hours.kitchen_help, [win]);
  assert.deepEqual(secondary.habits, ['home_cleaning']);
  assert.deepEqual(owner.criteria, [{ requirements: 'Có kinh nghiệm', notes: '' }]);
  assert.ok(!owner.rates.some(row => ['41000', '99999', '88888'].includes(row.amount)));
  assert.ok(secondary.rates.some(row => row.amount === '41000'));
  await assert.rejects(rpc(db, other, 'lamthem_recruitment_suggestions', [requester.id]), { code: '42501' });
  await assert.rejects(rpc(db, null, 'lamthem_recruitment_suggestions', [requester.id]), { code: '42501' });
  await assert.rejects(rpc(db, { ...requester, anonymous: true }, 'lamthem_recruitment_suggestions', [requester.id]), { code: '42501' });
  await assert.rejects(contact(db, requester, 'select suggestions from lamthem.recruitment_suggestion_cache'), { code: '42501' });

  const change = (actor, values, id = randomUUID()) => rpc(db, actor, 'lamthem_admin_recruitment_activity_defaults',
    [values, 'Réglage de recette', id]);
  const sorted = [...initial].reverse();
  await assert.rejects(change(requester, sorted), { code: '42501' });
  await assert.rejects(change(observer, sorted), { code: '42501' });
  await assert.rejects(change(home, sorted), { code: '42501' });
  await assert.rejects(change(supervisor, [...initial.slice(0, 5), initial[0]]), { code: '22023' });
  await assert.rejects(change(supervisor, [...initial.slice(0, 5), 'fake_activity']), { code: '22023' });
  const mutation = randomUUID();
  const receipt = await change(supervisor, sorted, mutation);
  assert.deepEqual(await change(supervisor, sorted, mutation), receipt);
  await assert.rejects(change(supervisor, initial, mutation), { code: '55000' });
  assert.deepEqual((await read()).defaults, sorted);
  const options = await rpc(db, supervisor, 'lamthem_admin_recruitment_activity_options');
  assert.deepEqual(options.defaults, sorted);
  assert.ok(initial.every(code => options.activities.some(item => item.code === code)));
  await assert.rejects(rpc(db, observer, 'lamthem_admin_recruitment_activity_options'), { code: '42501' });
  const settings = await rpc(db, supervisor, 'lamthem_admin_read', ['settings', {}]);
  assert.deepEqual(Number(settings.radius), 5000);
  assert.equal((await db.query("select count(*) from lamthem.admin_journal where action='recruitment_activities'")).rows[0].count, '1');
  const effects = (await db.query(`select (select count(*) from lamthem.invitations) invitations,
    (select count(*) from lamthem.match_bookings) bookings,(select count(*) from lamthem.mission_reminders) reminders`)).rows[0];
  assert.deepEqual(effects, { invitations: '0', bookings: '0', reminders: '0' });
  return { passed: ['initial settings', 'distinct requests and time ranges', '30-day period', 'city boundary and address',
    'draft and recipe exclusions', 'private habits, rates and criteria', 'shared cache under concurrency',
    'authorization and RLS', 'admin configuration, validation and idempotency', 'no recruiting side effects'], coldMs, warmMs };
}
