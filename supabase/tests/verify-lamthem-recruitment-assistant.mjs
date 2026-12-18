import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { shiftDays, todayInVietnam } from '../../lamthem/src/domain/calendar.js';
import { datesForPattern, draftFromNeed } from '../../lamthem/src/domain/recruitment-assistant.js';
import { recruitmentPayload } from '../../lamthem/src/domain/recruitment.js';
import { decideWorkers } from '../functions/lamthem-match-workers/matching.js';
import { contact, rpc } from './verify-lamthem-phase14.mjs';

const seed = { activity_code: 'restaurant_service', headcount: 2, timing: 'planned',
  pattern: [{ day_offset: 0, start: '18:00', end: '22:00' }, { day_offset: 0, start: '23:00', end: '00:00' },
    { day_offset: 2, start: '18:00', end: '22:00' }],
  address: '12 Đường Thử', area: 'Nha Trang', address_alias: 'Nhà hàng mẫu', pay_type: 'hourly',
  pay_vnd_per_person: '35000', requirements: '', notes: 'Cửa chính', selection_mode: 'favorites', radius_m: 3000,
  position: { latitude: 12.25, longitude: 109.19 } };

async function counts(db) {
  return (await db.query("select (select count(*) from lamthem.jobs) jobs,"
    + "(select count(*) from lamthem.invitation_events) invitations,(select count(*) from lamthem.match_bookings) bookings,"
    + "(select count(*) from lamthem.mission_reminders) reminders,(select count(*) from lamthem.push_deliveries) push")).rows[0];
}

export async function verifySavedNeeds(db, open) {
  const requester = { id: randomUUID() };
  const worker = { id: randomUUID() };
  for (const account of [requester, worker]) {
    await db.query("insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values($1,$2,'{}','{}')",
      [account.id, account.id + '@example.invalid']);
    await db.query("insert into lamthem.profiles(user_id,display_name,city,area) values($1,'Recette modèle','Nha Trang','Lộc Thọ')", [account.id]);
  }
  const timings = {};
  const measure = async (name, fn) => {
    const start = performance.now();
    const value = await fn();
    timings[name] = Math.round((performance.now() - start) * 100) / 100;
    return value;
  };
  const before = await counts(db);
  const id = randomUUID();
  const save = (template = seed, revision = 0, who = requester, title = 'Ca tối', connection = db) =>
    rpc(connection, who, 'lamthem_save_need', [who.id, id, revision, title, template]);
  const list = who => rpc(db, who, 'lamthem_list_saved_needs', [who.id, null, null]);
  const connection = await open();
  const [first, repeated] = await Promise.all([
    measure('save_ms', () => save()),
    save(seed, 0, requester, 'Ca tối', connection),
  ]);
  assert.equal(first.item.revision, 1);
  assert.deepEqual(repeated.item, first.item);
  assert.deepEqual((await save()).item, first.item);
  assert.deepEqual(await counts(db), before);
  assert.deepEqual((await measure('read_ms', () => list(requester))).items, [first.item]);
  assert.deepEqual((await list(worker)).items, []);
  await assert.rejects(rpc(db, worker, 'lamthem_list_saved_needs', [requester.id, null, null]), { code: '42501' });
  await assert.rejects(rpc(db, null, 'lamthem_list_saved_needs', [requester.id, null, null]), { code: '42501' });
  await assert.rejects(rpc(db, { ...requester, anonymous: true }, 'lamthem_list_saved_needs', [requester.id, null, null]), { code: '42501' });
  await assert.rejects(contact(db, worker, 'select template from lamthem.saved_recruitment_needs'), { code: '42501' });
  await assert.rejects(save(seed, 1, worker, 'Volé'), { code: '40001' });
  await assert.rejects(rpc(db, requester, 'lamthem_save_need', [requester.id, randomUUID(), 0, 'ca tối', seed]), { code: '23505' });
  for (const invalid of [
    { ...seed, headcount: 0 }, { ...seed, pay_vnd_per_person: '500.2' }, { ...seed, radius_m: 123 },
    { ...seed, position: {latitude: 125, longitude: 109.19} },
    { ...seed, pattern: [{ day_offset: 0, start: '18:00', end: '22:00' }, { day_offset: 0, start: '19:00', end: '21:00' }] },
    { ...seed, pattern: [{ day_offset: 0, start: '18:00', end: '22:00', day: '2030-01-01' }] },
    { ...seed, invitation_ids: [id] },
  ]) await assert.rejects(save(invalid, 1), { code: '22023' });

  const updated = await save({ ...seed, headcount: 3 }, 1, requester, 'Phục vụ buổi tối');
  assert.equal(updated.item.revision, 2);
  await assert.rejects(save({ ...seed, headcount: 4 }, 1), { code: '40001' });
  const anIndependentRequest = draftFromNeed(updated.item.template, { description: 'Phục vụ buổi tối' });
  anIndependentRequest.slots = datesForPattern(updated.item.template.pattern, shiftDays(todayInVietnam(), 2));
  const input = recruitmentPayload(anIndependentRequest);
  const key = randomUUID();
  const request = await rpc(db, requester, 'lamthem_save_recruitment', [requester.id, anIndependentRequest.id, 0, key, input, true]);
  assert.equal(request.totals.budget_vnd, '945000');
  assert.deepEqual(await rpc(db, requester, 'lamthem_save_recruitment', [requester.id, anIndependentRequest.id, 0, key, input, true]), request);
  assert.deepEqual((await list(requester)).items, [updated.item]);
  await rpc(db, requester, 'lamthem_set_match_job_location', [requester.id, request.id, request.revision, 12.25, 109.19]);
  await db.query("insert into lamthem.worker_activities(worker_id,activity_id,min_hourly_vnd) select $1,id,30000 from lamthem.activities where code='restaurant_service'", [worker.id]);
  await db.query("insert into lamthem.match_reference_locations values($1,'Vị trí fictive',12.252,109.19)", [worker.id]);
  await db.query('insert into lamthem.match_favorites values($1,$2)', [requester.id, worker.id]);
  for (const day of new Set(anIndependentRequest.slots.map(slot => slot.day))) {
    await db.query('insert into lamthem.schedule_rules values($1,$2,$3)',
      [worker.id, day, JSON.stringify([{ start: '17:00', end: '24:00' }])]);
  }
  const snapshots = [];
  for (const mode of ['manual','auto','favorites']) {
    const snapshot = await measure('matching_' + mode + '_ms', async () =>
      (await db.query('select lamthem.match_snapshot($1,$2,$3,$4,false,statement_timestamp()) as result',
        [requester.id, request.id, '3000', mode])).rows[0].result);
    assert.equal(snapshot.status, 'ok');
    const { result } = decideWorkers(snapshot, { page: 1, expanded: false });
    assert.equal(result.mode, mode);
    assert.equal(result.eligible_count, 1);
    snapshots.push(result.eligible_count);
  }

  await rpc(db, worker, 'lamthem_remove_need', [worker.id, id, 2]);
  assert.equal((await list(requester)).items.length, 1);
  await rpc(db, requester, 'lamthem_remove_need', [requester.id, id, 2]);
  await rpc(db, requester, 'lamthem_remove_need', [requester.id, id, 2]);
  assert.deepEqual((await list(requester)).items, []);
  assert.deepEqual(await rpc(db, requester, 'lamthem_get_recruitment', [requester.id, request.id]), request);
  assert.deepEqual(await counts(db), { ...before, jobs: String(Number(before.jobs) + 1) });
  return { passed: ['CRUD', 'permissions', 'idempotence', 'absence d’effets métier', 'copie indépendante', 'trois modes de matching'], timings, snapshots };
}
